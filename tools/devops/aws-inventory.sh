#!/usr/bin/env bash
set -uo pipefail
if [[ $# -lt 1 || $# -gt 2 ]]; then
  printf 'Usage: bash aws-inventory.sh <region> [profile]\n' >&2
  exit 2
fi
command -v aws >/dev/null || { printf 'AWS CLI unavailable.\n' >&2; exit 1; }
export AWS_PAGER=''
region=$1
aws_args=(--region "$region")
if [[ $# -eq 2 ]]; then aws_args+=(--profile "$2"); fi
aws --version
printf 'Selected region: %s\n' "$region"
aws "${aws_args[@]}" sts get-caller-identity --output json || exit 1

failed=0
read_aws() {
  local label=$1
  shift
  printf '\n%s\n' "$label"
  aws "${aws_args[@]}" "$@" --output json || failed=1
}
read_aws 'VPCs and associated CIDRs' ec2 describe-vpcs --query 'Vpcs[].{Id:VpcId,Default:IsDefault,CIDRs:CidrBlockAssociationSet[?CidrBlockState.State==`associated`].CidrBlock}'
read_aws 'Subnets' ec2 describe-subnets --query 'Subnets[].{Id:SubnetId,VPC:VpcId,AZ:AvailabilityZone,CIDR:CidrBlock}'
read_aws 'Availability Zones' ec2 describe-availability-zones --filters Name=state,Values=available Name=zone-type,Values=availability-zone --query 'AvailabilityZones[].ZoneName'
read_aws 'EC2' ec2 describe-instances --query 'Reservations[].Instances[].{Id:InstanceId,VPC:VpcId,State:State.Name}'
read_aws 'Elastic IP count' ec2 describe-addresses --query 'length(Addresses)'
read_aws 'NAT gateways' ec2 describe-nat-gateways --query 'NatGateways[].{Id:NatGatewayId,VPC:VpcId,State:State}'
read_aws 'Beanstalk applications' elasticbeanstalk describe-applications --query 'Applications[].ApplicationName'
read_aws 'Beanstalk environments' elasticbeanstalk describe-environments --query 'Environments[].{Name:EnvironmentName,App:ApplicationName,Status:Status,Health:Health,Version:VersionLabel}'
read_aws 'Node 24 solution stacks' elasticbeanstalk list-available-solution-stacks --query 'SolutionStacks[?contains(@, `Node.js 24`)]'
read_aws 'Load balancers' elbv2 describe-load-balancers --query 'LoadBalancers[].{Name:LoadBalancerName,VPC:VpcId,State:State.Code}'
read_aws 'Certificates' acm list-certificates --query 'CertificateSummaryList[].{Domain:DomainName,Status:Status}'
read_aws 'DNS zones' route53 list-hosted-zones --query 'HostedZones[].{Name:Name,Private:Config.PrivateZone}'
read_aws 'Database instances' rds describe-db-instances --query 'DBInstances[].{Name:DBInstanceIdentifier,Engine:Engine,Status:DBInstanceStatus}'
read_aws 'Database clusters' rds describe-db-clusters --query 'DBClusters[].{Name:DBClusterIdentifier,Engine:Engine,Status:Status}'
exit "$failed"
