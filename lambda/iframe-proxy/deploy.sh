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

# --- Function URL -----------------------------------------------------------
echo "==> Configuring Function URL"
if aws lambda get-function-url-config --function-name "$FUNCTION_NAME" --region "$REGION" >/dev/null 2>&1; then
  aws lambda update-function-url-config \
    --region "$REGION" \
    --function-name "$FUNCTION_NAME" \
    --auth-type NONE \
    --invoke-mode BUFFERED \
    --cors '{"AllowOrigins":["*"],"AllowMethods":["GET"],"AllowHeaders":["*"],"MaxAge":3600}' >/dev/null
else
  aws lambda create-function-url-config \
    --region "$REGION" \
    --function-name "$FUNCTION_NAME" \
    --auth-type NONE \
    --invoke-mode BUFFERED \
    --cors '{"AllowOrigins":["*"],"AllowMethods":["GET"],"AllowHeaders":["*"],"MaxAge":3600}' >/dev/null
fi

# Function URLs with auth NONE need a resource-based permission policy
if ! aws lambda get-policy --function-name "$FUNCTION_NAME" --region "$REGION" 2>/dev/null | grep -q "FunctionURLAllowPublicAccess"; then
  aws lambda add-permission \
    --region "$REGION" \
    --function-name "$FUNCTION_NAME" \
    --statement-id FunctionURLAllowPublicAccess \
    --action lambda:InvokeFunctionUrl \
    --principal "*" \
    --function-url-auth-type NONE >/dev/null
fi

URL=$(aws lambda get-function-url-config \
  --region "$REGION" \
  --function-name "$FUNCTION_NAME" \
  --query FunctionUrl \
  --output text)

rm -f function.zip

echo
echo "Function URL: $URL"
echo
echo "Set this in Amplify Hosting → Environment variables:"
echo "  VITE_IFRAME_PROXY_URL = ${URL%/}"
