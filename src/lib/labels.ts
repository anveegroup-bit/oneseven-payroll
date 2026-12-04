import type { FilingKind } from "@prisma/client";

export const FILING_LABEL: Record<FilingKind, string> = {
  PF_ECR: "PF – ECR & challan",
  ESI: "ESI – contribution",
  PT: "Professional tax",
  TDS_CHALLAN: "TDS on salary – challan 281",
  FORM_24Q: "TDS return – Form 24Q",
};

export const DEPARTMENTS = ["Design", "Sales", "Projects", "Operations", "Finance", "HR", "Admin"];
