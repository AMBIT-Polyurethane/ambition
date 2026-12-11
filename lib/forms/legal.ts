// The legal wording on AMBIT's forms, word for word. Never shorten, reword or "tidy" it: it is what customers sign.
//
// The Credit Application's wording is AMBIT's Jotform credit application ("Last Revision 03 03 2025"), word for word,
// with only its typos corrected (Dec 11, 2026). A change to it is a new version below, never an edit in place: every
// signed form keeps the version it was signed on (data._terms), so its printout shows exactly what its signers saw.

/** The Jotform's wording exactly as it was, typos and all (version 2026-12-11). Kept for forms signed on it. */
const JF_BANK_AUTH =
  "Execution of the credit application shall constitute written authorization to the bank listed below to release account information to AMBIT Polyurethane LLC and/or it's subsidiaries for the purpose of a credit worthiness assement and consideration of extending credit to the account holder.";

/** Bank step: the written authorization for the customer's bank to release account information. */
export const CREDIT_BANK_AUTH =
  "Execution of the credit application shall constitute written authorization to the bank listed below to release account information to AMBIT Polyurethane LLC and/or its subsidiaries for the purpose of a creditworthiness assessment and consideration of extending credit to the account holder.";

/** Sign step: the credit agreement the authorized signers accept for the Purchaser and Guarantors. */
const JF_AGREEMENT =
  "The undersigned's, on behalf of Purchaser and Guarantors, do hereby certify that Purchaser is solvent and capable of meeting its obligations hereunder, that the information given (including Purchaser's attached financial statement) is correct and complete, and further agree to permit AMBIT Polyurethane LLC and/or any subsidiary or affiliate (hereinafter \"AMBIT\") to use this information to obtain additional credit information and to request credit reports from credit bureaus (including consumer reporting agencies) regarding their respective commercial or personal credit and otherwise to investigate their respective creditworthiness before extending credit now or at any time in the future. All such information has been submitted for the purpose of obtaining credit. If, after reviewing all credit information, this application is approved, it is agreed and understood by Purchaser and Guarantors that all purchases will be paid in full and, unless otherwise agreed to in writing by AMBIT, all purchases shall be governed by AMBIT's Terms and Conditions of Sale (the \"Terms. Purchaser acknowledges reviewing the Terms prior to signing this Agreement. The Terms may be revised by AMBIT, and such revisions shall be binding on Purchaser. Purchaser is responsible for regularly reviewing the Terms prior to each purchase from AMBIT to ensure Purchaser's acceptance thereof. Purchaser and Guarantors agree that any invoice remaining unpaid past the due date will be subject to an annual finance charge equal to the lesser of 18% per annum or the maximum rate of interest allowed by law multiplied by the unpaid amount. If the indebtedness is not paid by Purchaser and Guarantors when due, and the indebtedness is placed in the hands of an attorney for collection, or suit is brought hereon, or the indebtedness is enforced through any judicial proceeding whatsoever, Purchaser and Guarantors agree to pay all reasonable attorney's fees, expenses, and court costs incurred by AMBIT. Purchaser and Guarantors agree that this contract is performable in Tarrant County, Texas, consent to personal jurisdiction in Texas and venue in Tarrant County, Texas, and waive the right to be sued elsewhere. THIS CREDIT AGREEMENT IS DELIVERED BY THE AUTHORIZED SIGNERS AND ACCEPTED BY PURCHASER AND GUARANTORS IN TARRANT COUNTY, TEXAS, AND SHALL BE GOVERNED BY AND CONSTRUED IN ACCORDANCE WITH THE SUBSTANTIVE LAWS OF THE STATE OF TEXAS AND APPLICABLE LAWS OF THE UNITED STATES OF AMERICA. The signatures below acknowledge they fully understand and agree to the above terms and expressly represent and warrant that they are authorized to bind Purchaser and Guarantors.";

export const CREDIT_AGREEMENT =
  "The undersigned, on behalf of Purchaser and Guarantors, do hereby certify that Purchaser is solvent and capable of meeting its obligations hereunder, that the information given (including Purchaser's attached financial statement) is correct and complete, and further agree to permit AMBIT Polyurethane LLC and/or any subsidiary or affiliate (hereinafter \"AMBIT\") to use this information to obtain additional credit information and to request credit reports from credit bureaus (including consumer reporting agencies) regarding their respective commercial or personal credit and otherwise to investigate their respective creditworthiness before extending credit now or at any time in the future. All such information has been submitted for the purpose of obtaining credit. If, after reviewing all credit information, this application is approved, it is agreed and understood by Purchaser and Guarantors that all purchases will be paid in full and, unless otherwise agreed to in writing by AMBIT, all purchases shall be governed by AMBIT's Terms and Conditions of Sale (the \"Terms\"). Purchaser acknowledges reviewing the Terms prior to signing this Agreement. The Terms may be revised by AMBIT, and such revisions shall be binding on Purchaser. Purchaser is responsible for regularly reviewing the Terms prior to each purchase from AMBIT to ensure Purchaser's acceptance thereof. Purchaser and Guarantors agree that any invoice remaining unpaid past the due date will be subject to an annual finance charge equal to the lesser of 18% per annum or the maximum rate of interest allowed by law multiplied by the unpaid amount. If the indebtedness is not paid by Purchaser and Guarantors when due, and the indebtedness is placed in the hands of an attorney for collection, or suit is brought hereon, or the indebtedness is enforced through any judicial proceeding whatsoever, Purchaser and Guarantors agree to pay all reasonable attorney's fees, expenses, and court costs incurred by AMBIT. Purchaser and Guarantors agree that this contract is performable in Tarrant County, Texas, consent to personal jurisdiction in Texas and venue in Tarrant County, Texas, and waive the right to be sued elsewhere. THIS CREDIT AGREEMENT IS DELIVERED BY THE AUTHORIZED SIGNERS AND ACCEPTED BY PURCHASER AND GUARANTORS IN TARRANT COUNTY, TEXAS, AND SHALL BE GOVERNED BY AND CONSTRUED IN ACCORDANCE WITH THE SUBSTANTIVE LAWS OF THE STATE OF TEXAS AND APPLICABLE LAWS OF THE UNITED STATES OF AMERICA. The signatures below acknowledge they fully understand and agree to the above terms and expressly represent and warrant that they are authorized to bind Purchaser and Guarantors.";

/** AMBIT's verification section (staff only): the Jotform's heading block. */
const JF_VERIFY =
  "Verification By AMBIT Polyurethane\nAMBIT Polyurethane 2925 Galleria Drive Arlington Texas- Arlington, TX 76011 Phone: (817) 677-1200 Info@AmbitPU.com\nAMBIT Customer Setup Foam & Personal Guarantee Last Revision 03 03 2025";

export const CREDIT_VERIFY =
  "Verification By AMBIT Polyurethane\nAMBIT Polyurethane, 2925 Galleria Drive, Arlington, TX 76011 · Phone: (817) 677-1200 · Info@AmbitPU.com\nAMBIT Customer Setup Form & Personal Guarantee · Last Revision 03 03 2025";

/** resign: forms signed on it should be sent back to sign the current wording (it left terms out). */
type Version = { label: string; text: Record<string, string>; resign?: boolean };

/** Each form's legal wording, by version. Note keys are the spec's note fields (bank_auth, cert, verify). */
export const LEGAL_VERSIONS: Record<string, { current: string; first: string; versions: Record<string, Version> }> = {
  credit_app: {
    current: "2026-12-11b",
    // Signed before versions were recorded: the app's first Credit Application (Nov 14 to Dec 11, 2026).
    first: "2026-11-14",
    versions: {
      "2026-11-14": {
        label: "the app's first Credit Application (Nov 14 to Dec 11, 2026), whose wording was shortened from the Jotform's",
        resign: true,
        text: {
          bank_auth: "Signing this application lets your bank share account information with AMBIT.",
          cert: "By signing, the undersigned, for the Purchaser and Guarantors, certify that the Purchaser is solvent and able to meet its obligations, that everything in this application is true, and authorize AMBIT Polyurethane to check the bank and trade references above and the Purchaser's credit.",
        },
      },
      "2026-12-11": {
        label: "AMBIT's full Credit Application wording (the Jotform's, Last Revision 03 03 2025, typos as they were)",
        text: { bank_auth: JF_BANK_AUTH, cert: JF_AGREEMENT, verify: JF_VERIFY },
      },
      "2026-12-11b": {
        label: "AMBIT's full Credit Application wording (the Jotform's, Last Revision 03 03 2025, typos corrected)",
        text: { bank_auth: CREDIT_BANK_AUTH, cert: CREDIT_AGREEMENT, verify: CREDIT_VERIFY },
      },
    },
  },
};

/** The version a submission was signed on (null: the form has no versioned wording). */
export function legalVersion(formKey: string, data: Record<string, unknown>): string | null {
  const v = LEGAL_VERSIONS[formKey];
  if (!v) return null;
  const got = typeof data._terms === "string" ? data._terms : null;
  return got && v.versions[got] ? got : v.first;
}

/** One note's wording in a version: the text, or null when that version didn't have it. */
export function legalText(formKey: string, version: string | null, noteKey: string): string | null | undefined {
  const v = LEGAL_VERSIONS[formKey];
  if (!v || !version) return undefined; // not versioned: use the spec's text
  return v.versions[version]?.text[noteKey] ?? null;
}

/** Signed on wording that left terms out, so it should go back to be signed again. */
export function needsResign(formKey: string, data: Record<string, unknown>): boolean {
  const v = LEGAL_VERSIONS[formKey];
  const at = legalVersion(formKey, data);
  return !!v && !!at && at !== v.current && !!v.versions[at]?.resign;
}
