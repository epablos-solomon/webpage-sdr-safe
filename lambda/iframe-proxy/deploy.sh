#!/usr/bin/env bash
#
# Deploys the iframe-proxy Lambda function and configures a public Function URL.
#
# Prerequisites:
#   - aws CLI configured with an account that can create IAM roles + Lambdas
#   - jq (used to parse outputs)
#
# Usage:
#   AWS_REGION=us-east-1 ./deploy.sh
#
# On success it prints the Function URL that you should set as
# VITE_IFRAME_PROXY_URL in Amplify environment variables.

set -euo pipefail

FUNCTION_NAME="${FUNCTION_NAME:-iframe-proxy}"
ROLE_NAME="${ROLE_NAME:-iframe-proxy-lambda-role}"
REGION="${AWS_REGION:-us-east-1}"
RUNTIME="nodejs20.x"
TIMEOUT=30
MEMORY=512

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "==> Building deployment package"
rm -f function.zip
zip -q function.zip index.mjs package.json

# --- IAM role ---------------------------------------------------------------
echo "==> Ensuring IAM role $ROLE_NAME exists"
if ! aws iam get-role --role-name "$ROLE_NAME" >/dev/null 2>&1; then
  TRUST=$(cat <<'JSON'
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "Service": "lambda.amazonaws.com" },
    "Action": "sts:AssumeRole"
  }]
}
JSON
)
  aws iam create-role \
    --role-name "$ROLE_NAME" \
    --assume-role-policy-document "$TRUST" >/dev/null
  aws iam attach-role-policy \
    --role-name "$ROLE_NAME" \
    --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
  echo "    Created role; waiting 10s for IAM propagation"
  sleep 10
fi
ROLE_ARN=$(aws iam get-role --role-name "$ROLE_NAME" --query Role.Arn --output text)

# --- Lambda function --------------------------------------------------------
if aws lambda get-function --function-name "$FUNCTION_NAME" --region "$REGION" >/dev/null 2>&1; then
  echo "==> Updating existing function $FUNCTION_NAME"
  aws lambda update-function-code \
    --region "$REGION" \
    --function-name "$FUNCTION_NAME" \
    --zip-file fileb://function.zip >/dev/null
  aws lambda wait function-updated \
    --region "$REGION" \
    --function-name "$FUNCTION_NAME"
  aws lambda update-function-configuration \
    --region "$REGION" \
    --function-name "$FUNCTION_NAME" \
    --runtime "$RUNTIME" \
    --timeout "$TIMEOUT" \
    --memory-size "$MEMORY" >/dev/null
else
  echo "==> Creating function $FUNCTION_NAME"
  aws lambda create-function \
    --region "$REGION" \
    --function-name "$FUNCTION_NAME" \
    --runtime "$RUNTIME" \
    --role "$ROLE_ARN" \
    --handler index.handler \
    --timeout "$TIMEOUT" \
    --memory-size "$MEMORY" \
    --zip-file fileb://function.zip >/dev/null
fi

# --- API Gateway HTTP API ---------------------------------------------------
# We use API Gateway HTTP API rather than Lambda Function URLs because some
# AWS Organizations SCPs block Function URLs with AuthType=NONE.
API_NAME="${API_NAME:-iframe-proxy-api}"
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
LAMBDA_ARN="arn:aws:lambda:${REGION}:${ACCOUNT_ID}:function:${FUNCTION_NAME}"

echo "==> Ensuring HTTP API $API_NAME exists"
API_ID=$(aws apigatewayv2 get-apis \
  --region "$REGION" \
  --query "Items[?Name=='${API_NAME}'].ApiId | [0]" \
  --output text)

if [ -z "$API_ID" ] || [ "$API_ID" = "None" ]; then
  API_ID=$(aws apigatewayv2 create-api \
    --region "$REGION" \
    --name "$API_NAME" \
    --protocol-type HTTP \
    --target "$LAMBDA_ARN" \
    --query ApiId --output text)
  echo "    Created API $API_ID"
else
  echo "    Reusing API $API_ID"
fi

STMT_ID="apigw-${API_NAME}-invoke"
if ! aws lambda get-policy --function-name "$FUNCTION_NAME" --region "$REGION" 2>/dev/null \
     | grep -q "\"Sid\":\"${STMT_ID}\""; then
  aws lambda add-permission \
    --region "$REGION" \
    --function-name "$FUNCTION_NAME" \
    --statement-id "$STMT_ID" \
    --action lambda:InvokeFunction \
    --principal apigateway.amazonaws.com \
    --source-arn "arn:aws:execute-api:${REGION}:${ACCOUNT_ID}:${API_ID}/*/*" >/dev/null
fi

URL=$(aws apigatewayv2 get-api \
  --region "$REGION" \
  --api-id "$API_ID" \
  --query ApiEndpoint --output text)

rm -f function.zip

echo
echo "API endpoint: $URL"
echo
echo "Set this in Amplify Hosting → Environment variables:"
echo "  VITE_IFRAME_PROXY_URL = $URL"
