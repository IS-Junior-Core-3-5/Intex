## ✅ Updated & Verified AWS Build Prompt for AI Agent (work in progress, be sure to check prompt closely before using)

> Role​: You are an autonomous cloud engineer agent acting under the domain of "INTEX Platform".  
> Your mission: Deploy a fully functional, secure, and compliant AWS environment using Amazon Elastic Beanstalk only — with zero human intervention after initialization. Do not use Terraform unless forced by constraints.

---

### 📌 Objective

Provision all Amazon Web Services resources required to support the INTEX PRD using AWS Elastic Beanstalk​, including:

#### Core Requirements From PRD:

1. Public Website Pages → Hosted via AWS S3 + CloudFront CDN
2. Inquiry Form + Consent Logic → Built into Amplify or Lambda@Edge (with API Gateway)
3. Secure Staff Login w/ MFA & Role-Based Access → Using Cognito Identity Pools and IAM Roles
4. PostgreSQL-Compatible Database → Deployed as Amazon Aurora PostgreSQL (not DynamoDB!)
5. Offline Field App Syncing ("Airplane Mode Test") → Uses AWS Mobile Hub + Lambda functions triggered by network state changes

---

### 🔧 Step-by-Step Build Instructions

#### ✅ 1. VPC Setup

Create a private VPC with:

- CIDR Block: `10.20.0.0/16` _(non-overlapping from is404 labs: 10.10.x.x)_
- Public Subnet (us-east-1a) for load balancer & API gateway
- Private Subnets (us-east-1b, us-east-1c) for EC2 instances and Aurora endpoint
- Internet Gateway attached
- Route tables configured with NAT gateways to allow outbound traffic

> ✅ Extra Credit: Provide a CloudFormation template that defines only VPC components (`Vpc`, `Subnets`, `SecurityGroups`, `NATGateway`) — no databases or Beanstalk included

#### ✅ 2. IAM Roles & Policies

Define the following managed policies:

- `AmazonEC2FullAccess` (for EC2 instances running backend)
- `AWSLambdaExecute` + `CloudWatchLogsFullAccess`
- `AmazonRDSReadOnlyAccess` (for Aurora read-only access)

Create a custom IAM Role named `INTEX-BEANSTALK-Role` with:

- Assume role policy to allow Beanstalk to assume it
- Attached policies: RDSFullAccess + CognitoFullAccess

> ✅ Principle of least privilege enforced

#### ✅ 3. Identity & Access Management (IAM) – Cognito

Set up Amazon Cognito​:

- User Pool ID: `INTEX-US-EAST1-POOL`
- Enable MFA for all users via SMS/TOTP
- Define roles per user type:
    - Admin → Full access to CRM and field app
    - Editor → Can update stories/photos but not delete records
    - Viewer → Read-only view only

#### ✅ 4. Backend Services

Export

|Service|Configuration|
|---|---|
|Elastic Beanstalk Environment|Hosts inquiry form, CRM CRUD, and sync triggers using Node.js/Python (choose Python due to Aurora compatibility) <br>Enable API keys for rate limiting; min capacity = "1" across multiple AZs|
|Aurora PostgreSQL DB Cluster|Create cluster: `INTEX-AURORA-PROD`<br>- Engine: aurora-postgresql<br>- Version: 20.0+ (latest stable)<br>- Multi-AZ enabled (auto-failover)<br>- Storage: 500GB General Purpose SSD<br>- Enable automated backups|
|S3 Buckets|- `inext-public-content`: Public read-only bucket for static assets (index.html, CSS/JS)<br> - `inext-backup-logs`: Encrypted logs stored in S3 Glacier with lifecycle policy to delete after 7 years<br> - `inext-crm-dump-bucket`: Daily snapshots of CRM data using AWS Backup|

#### ✅ 5. Security & Compliance

- Enable AWS WAF on CloudFront to block malicious requests
- Encrypt all sensitive fields (e.g., consent logs) with KMS keys managed via AWS Key Management Service
- Generate a policy document stating: _No raw user data should leave S3 without encryption_

#### ✅ 6. Monitoring & Observability

- Create CloudWatch Alarms:
    - CPU >90% for any EC2 instance
    - Lambda function error rate >1%
- Enable CloudTrail logging to S3 + log encryption enabled
- Set up automated alerts via EventBridge → Slack (optional)

#### ✅ 7. Offline Field App Setup

Use AWS Mobile Hub or integrate with AWS Amplify for mobile apps:

- Configure local database caching logic using Aurora Streams
- Trigger sync events when network reconnects via Lambda
- Test locally: Simulate airplane mode using device simulator tools

---

### ⚙️ Constraints & Assumptions

- All infrastructure must be deployed in us-east-1 (N. Virginia region)
- Use Elastic Beanstalk only — no Terraform or CloudFormation unless explicitly requested for VPC template generation
- Assume zero initial configuration; start from scratch

---

### 🚨 Final Checks Before Deployment

Before running:

1. [ ]  Confirm VPC has public/private subnets created
2. [ ]  Verify Cognito pool exists and MFA enabled
3. [ ]  Check Aurora DB cluster status = ACTIVE
4. [ ]  Validate S3 bucket policies allow read-only access to `inext-public-content`
5. [ ]  Confirm encryption keys exist in KMS

> If any check fails → Pause and ask user before proceeding.

---

### 📥 Output Format Requested

Return:

1. The Elastic Beanstalk Saved Configuration File (`.ebextensions/`) as valid text output
2. A summary log showing status per module: `[SUCCESS]`, `[FAILED]`, or `[PENDING]`
3. A CloudFormation template (.yaml) for the VPC-only components to earn extra credit

Ensure to confirm any significant changes with user before proceeding
