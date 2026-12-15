ALTER TABLE "StudentProfile"
ADD COLUMN "disclosureConsent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "disclosureConsentAt" TIMESTAMP(3);
