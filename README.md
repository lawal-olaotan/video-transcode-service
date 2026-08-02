# video-transcode-service

An AWS Lambda function that transcodes uploaded videos into adaptive-bitrate HLS streams using **AWS Elemental MediaConvert**. It's triggered by S3 `ObjectCreated` events: when a video lands in an S3 bucket, the function kicks off a MediaConvert job that produces 1080p/720p/360p HLS renditions.

## How it works

1. A video file is uploaded to an S3 bucket (e.g. `videos/{videoId}.mp4`).
2. S3 is configured to emit an `ObjectCreated` event to this Lambda function for that prefix.
3. The handler (`index.ts`) reads the event's `Records`, extracting the bucket name, object key, and region for each uploaded object.
4. It derives a `videoId` from the object key (expects the format `videos/{videoId}.<ext>` — the id is the filename without extension).
5. It calls MediaConvert's `CreateJobCommand` with:
   - **Input**: the uploaded S3 object.
   - **Output**: an HLS output group written to `s3://{bucket}/output/{videoId}/`, with three renditions (1080p, 720p, 360p) using H.264/AAC, QVBR rate control, and a single-directory HLS manifest.
6. MediaConvert runs the transcode job asynchronously in AWS — this function only *submits* the job and returns; it does not wait for the transcode to finish.

### Notes / current constraints

- All records in a single S3 event invocation must belong to the **same AWS region** — if they don't, the function logs an error and skips processing entirely (no partial processing).
- If an object key doesn't match the expected `videos/{videoId}.<ext>` pattern (i.e. no filename segment to extract an id from), that individual record is skipped with a logged error, but other records in the batch still proceed.
- The MediaConvert job's IAM role (`Role` in the job params) is separate from the Lambda's own execution role — MediaConvert assumes it to read from/write to S3.

## Tech stack

- **Runtime**: [Bun](https://bun.sh) (used for install/build/bundling; the compiled output runs on Node.js in Lambda)
- **Language**: TypeScript
- **AWS SDK v3**: `@aws-sdk/client-mediaconvert`, `@aws-sdk/client-s3`
- **Deployment target**: AWS Lambda (Node.js runtime), triggered via S3 event notifications

## Project structure

```
.
├── index.ts                       # Lambda handler — the entire service logic lives here
├── package.json                   # scripts + dependencies
├── tsconfig.json                  # TypeScript config (bundler mode, strict)
├── .github/workflows/
│   └── deploy-lambda.yml          # CI: builds, zips, and deploys to Lambda on push to main
└── build/                         # generated build output (gitignored)
```

## Prerequisites

- [Bun](https://bun.sh) installed locally
- An AWS account with:
  - A MediaConvert-enabled region
  - An IAM role MediaConvert can assume to read/write S3 (see `MEDIACONVERT_ROLE_ARN` below)
  - An S3 bucket configured to send `ObjectCreated` notifications to this Lambda function

## Environment variables

Copy `.env` (not committed) with the following:

| Variable | Required | Description |
|---|---|---|
| `MEDIACONVERT_ROLE_ARN` | Yes | IAM role ARN that MediaConvert assumes to access S3 for reading input and writing output renditions. The handler throws at runtime if this is unset. 

## Local development

```bash
bun install

# Watch/rebuild on change (splitting, hot reload)
bun run build:dev
```

There's no local invoke script yet — the fastest way to test end-to-end is to deploy and upload a test file to the trigger bucket, or invoke the handler directly with a mocked `S3Event` payload via a small script.

## Build & package

```bash
bun run build   # bundles index.ts -> build/, installs production deps into build/
bun run zip      # zips build/ into build/build.zip for Lambda deployment
```

`bun run build` bundles with `--packages external`, then does a clean `bun install --production` inside `build/` — this keeps the deployment artifact minimal (only production dependencies, no devDependencies).

## Deployment

Deployment is automated via GitHub Actions (`.github/workflows/deploy-lambda.yml`) on every push to `main`:

1. Checkout, install deps, build, and zip (as above).
2. Authenticate to AWS using **OIDC** (`aws-actions/configure-aws-credentials`) — no long-lived AWS keys are stored in GitHub; the workflow assumes an IAM role (`AWS_ROLE_ARN` secret) scoped to this repo via a trust policy.
3. `aws lambda update-function-code` pushes the new zip to the target function (`AWS_LAMBDA_FUNCTION_NAME` secret).
4. Waits for the update to finish (`aws lambda wait function-updated`) before the job completes.

### Required GitHub repo secrets

| Secret | Purpose |
|---|---|
| `AWS_ROLE_ARN` | IAM role the workflow assumes via OIDC to perform the deploy |
| `AWS_REGION` | Region of the target Lambda function |
| `AWS_LAMBDA_FUNCTION_NAME` | Name of the Lambda function to update |

The IAM role behind `AWS_ROLE_ARN` needs at minimum `lambda:UpdateFunctionCode` and `lambda:GetFunctionConfiguration`/`lambda:GetFunction` (for the wait step) scoped to the target function, plus a trust policy restricting `AssumeRoleWithWebIdentity` to this repo (see the OIDC identity provider set up for GitHub Actions).
