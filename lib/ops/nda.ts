// The AMBIT-OPS private beta Confidentiality and Non-Disclosure Agreement (0131). Every person signs it with their
// finger before they get a login (the invite page) or before they can use AMBIT-OPS (people already on a team).
// The text is fixed per version; what each person signed is fingerprinted (SHA-256 of ndaText()) and saved with
// their signature. Change the wording → bump NDA_VERSION.
//
// Drafted for AMBIT to have its attorney review before it is sent to anyone.

export const NDA_VERSION = "2026-12-03";
export const NDA_TITLE = "AMBIT-OPS Private Beta Confidentiality and Non-Disclosure Agreement";

export type NdaSection = { h: string; p: string[] };

/** The agreement for one company. `{co}` is the contractor's company name. */
export function ndaSections(company: string): NdaSection[] {
  const co = company.trim() || "the Company";
  return [
    {
      h: "Parties",
      p: [
        `This Confidentiality and Non-Disclosure Agreement (the "Agreement") is made between AMBIT Polyurethane LLC, 2925 Galleria Drive, Arlington, Texas 76011, together with its affiliates ("AMBIT"), and ${co} (the "Company"), and also between AMBIT and the individual who signs this Agreement below (the "Signer"). The Company and the Signer are each called a "Recipient" and together the "Recipients." Each obligation in this Agreement applies to the Company and to the Signer personally.`,
        "The Agreement takes effect the moment the Signer signs it (the \"Effective Date\"). Signing electronically, including by drawing a signature with a finger, stylus or mouse, has the same legal effect as signing a paper original in ink.",
      ],
    },
    {
      h: "1. Purpose and the Beta Program",
      p: [
        "AMBIT is developing AMBIT-OPS, a private, unreleased business operations software platform for spray foam and insulation contractors, delivered inside the AMBIT Intelligence application (together with every related website, application, feature, tool, service, file and material, the \"Beta Software\").",
        "AMBIT is inviting a small number of hand-picked contractors to use the Beta Software before it is released (the \"Beta Program\") so that AMBIT can test it and improve it. The Recipients may use the Beta Software only for that purpose and only under this Agreement (the \"Purpose\").",
        "The Recipients acknowledge that the existence of the Beta Program, the Beta Software and everything about them are trade secrets and confidential business information of AMBIT, and that AMBIT is giving access only because the Recipients agree to keep all of it completely secret.",
      ],
    },
    {
      h: "2. What Is Confidential",
      p: [
        "\"Confidential Information\" means all non-public information that AMBIT discloses or makes available to a Recipient, or that a Recipient sees, learns or receives in connection with the Beta Program, in any form or medium, whether or not it is marked or described as confidential. Confidential Information includes, without limitation:",
        "(a) the Beta Software itself and every part of it, including its screens, user interface, layouts, designs, colors, icons, wording, menus, workflows, features, functions, settings, reports, dashboards, calculations, formulas, pricing logic, scheduling and dispatch logic, job costing and yield methods, takeoff methods, data structures and databases;",
        "(b) the artificial intelligence features of the Beta Software, including any assistant, voice, plan-reading, takeoff, estimating, scheduling or recommendation feature, and the prompts, instructions, behavior, outputs and results of any of them;",
        "(c) source code, object code, software architecture, integrations, connections to other systems, application programming interfaces, security measures and technical documentation;",
        "(d) videos, including the invitation video that opened this Agreement, presentations, training material, guides, help text, emails, text messages and any other material AMBIT provides about the Beta Software;",
        "(e) AMBIT's plans, product roadmaps, release dates, features under development, business strategies, pricing and pricing plans, costs, margins, vendors, partners, customers, contractors in the Beta Program and the terms of AMBIT's relationships with any of them;",
        "(f) the existence, nature, timing, participants and results of the Beta Program, and the fact that AMBIT is developing the Beta Software at all;",
        "(g) login credentials, invitation links and access codes; and",
        "(h) all notes, copies, summaries, analyses, compilations, images and recordings that contain, reflect or are made from any of the above, by anyone.",
      ],
    },
    {
      h: "3. What Is Not Confidential",
      p: [
        "Confidential Information does not include information that the Recipient can show with written records: (a) is or becomes generally available to the public through no act or omission of any Recipient or anyone the Recipient gave access to; (b) the Recipient lawfully knew before AMBIT disclosed it, without any duty of confidentiality; (c) the Recipient lawfully received from a third party who had the right to disclose it without any duty of confidentiality; or (d) the Recipient developed independently without using or referring to any Confidential Information.",
        "Information is not considered public or known merely because individual parts of it are public or known, or because it could be pieced together from several public sources. The Company's own business data that it enters into the Beta Software (its customers, jobs and records) remains the Company's information and is treated as described in Section 13.",
      ],
    },
    {
      h: "4. Duty of Confidentiality",
      p: [
        "Each Recipient will hold all Confidential Information in the strictest confidence, will protect it with at least the degree of care it uses for its own most sensitive information and in no event less than reasonable care, and will use it only for the Purpose.",
        "Each Recipient will not disclose, publish, describe, demonstrate, display, transmit or otherwise make available any Confidential Information to any person or entity, including any person inside the Company's own organization, except as expressly permitted in Section 6.",
        "Each Recipient will not use any Confidential Information to compete with AMBIT, to build, improve or advise on any other software or service, or for any purpose other than the Purpose.",
      ],
    },
    {
      h: "5. Prohibited Conduct",
      p: [
        "Without limiting Section 4, each Recipient will not, and will not allow or help anyone else to:",
        "(a) take, save or share any screenshot, screen capture or screen clipping of any part of the Beta Software;",
        "(b) make any screen recording, video, audio recording, live stream or broadcast of the Beta Software or of anyone using it, by any means, including recording software, phone and computer screen-recording features, video calls and screen sharing;",
        "(c) photograph or film any screen, printout or device showing the Beta Software, with any camera or device;",
        "(d) copy, print, download, export, reproduce, transcribe, distribute, redistribute, forward, sell, rent, lend, license or transfer any part of the Beta Software or any Confidential Information, except printouts and exports of the Company's own business records that the Beta Software is designed to produce for the Company's internal business use;",
        "(e) post, upload, publish or describe the Beta Software, the Beta Program or any Confidential Information on any social media, website, forum, group, chat, review site, podcast, video platform, trade publication or any other public or semi-public place;",
        "(f) show, demonstrate or describe the Beta Software to any customer, supplier, competitor, contractor, consultant, investor, family member, friend or other person;",
        "(g) share, lend or disclose any login, password, invitation link or access code, or let anyone use the Recipient's account or device while signed in;",
        "(h) upload, paste, enter or describe any Confidential Information into any artificial intelligence tool, chatbot, search engine, translation service or other outside service;",
        "(i) reverse engineer, decompile, disassemble, scrape, crawl, probe, test the security of, or try to discover the source code, underlying ideas, algorithms, prompts or structure of the Beta Software;",
        "(j) copy, imitate or reproduce the look, feel, features, workflows or design of the Beta Software, or create any derivative work from it;",
        "(k) remove, cover or alter any confidentiality notice, watermark or label on the Beta Software or any Confidential Information; or",
        "(l) try to do, or encourage or help anyone else to do, any of the above.",
        "Each Recipient will keep every device used to access the Beta Software protected with a screen lock and will not leave the Beta Software open where others can see it.",
      ],
    },
    {
      h: "6. People Inside the Company's Organization",
      p: [
        "These confidentiality obligations apply to people inside the Company's organization exactly as they apply to outsiders. This includes owners, partners, officers, managers, employees, crew members, office staff, subcontractors, consultants, family members and every other person who works for or with the Company.",
        "No Recipient may share, show or describe the Beta Software or any Confidential Information to any person, inside or outside the Company, who has not (a) received their own separate invitation from AMBIT, (b) signed their own copy of this Agreement or another confidentiality agreement acceptable to AMBIT, and (c) been given their own user account (a \"Sub-User Account\") in the Beta Software.",
        "If the Company wants another person in its organization to use the Beta Software, the Company must request a separate invitation for that person through the Beta Software or from AMBIT. AMBIT may approve or deny any request in its sole discretion. A Sub-User Account is not created, and the person may not be given access of any kind, until that person has signed this Agreement.",
        "The Company is responsible for every person it invites or allows to use the Beta Software and for any breach of this Agreement by any of them, as if the Company had committed the breach itself.",
      ],
    },
    {
      h: "7. Accounts, Credentials and Security",
      p: [
        "Each login is personal to the person it was issued to. Each Recipient will keep its credentials secret, will use a strong password, will not share an account, and will sign out of shared or public devices.",
        "Each Recipient will notify AMBIT immediately, and in any event within twenty-four (24) hours, after learning of any actual or suspected unauthorized access, use, disclosure, screenshot, recording, loss or theft of any Confidential Information, credentials or device, and will cooperate fully with AMBIT to stop it, recover any material and limit any harm.",
      ],
    },
    {
      h: "8. Disclosure Required by Law",
      p: [
        "If a Recipient is required by law, regulation, subpoena or court order to disclose Confidential Information, the Recipient will (to the extent the law allows) give AMBIT prompt written notice before disclosing it, cooperate with AMBIT's efforts to obtain a protective order or other remedy, and disclose only the minimum information it is legally required to disclose.",
        "Nothing in this Agreement prohibits any Recipient from reporting a possible violation of law to a government agency, from making disclosures protected by whistleblower laws, or from any disclosure permitted under the Defend Trade Secrets Act, 18 U.S.C. § 1833(b), including disclosure of a trade secret in confidence to a government official or an attorney solely for the purpose of reporting or investigating a suspected violation of law, or in a sealed court filing.",
      ],
    },
    {
      h: "9. Feedback",
      p: [
        "AMBIT welcomes the Recipients' comments, suggestions, ideas, bug reports and other feedback about the Beta Software (\"Feedback\"). All Feedback belongs to AMBIT. Each Recipient assigns to AMBIT all rights in its Feedback and agrees that AMBIT may use, change and include any Feedback in any product or service without any obligation, credit or payment to the Recipient. Feedback is AMBIT's Confidential Information.",
      ],
    },
    {
      h: "10. Ownership; No License",
      p: [
        "The Beta Software and all Confidential Information are and will remain the sole and exclusive property of AMBIT and its licensors, including all patents, copyrights, trademarks, trade secrets and other intellectual property rights in them. Except for the limited, revocable, non-exclusive, non-transferable right to use the Beta Software for the Purpose during the Beta Program, nothing in this Agreement grants any Recipient any right, title, license or interest in the Beta Software or any Confidential Information.",
      ],
    },
    {
      h: "11. Beta Software Is Provided \"As Is\"",
      p: [
        "The Recipients understand that the Beta Software is unfinished, may contain errors, may be changed, interrupted or discontinued at any time, and may lose or change data. The Recipients should keep their own records of anything important. AMBIT provides the Beta Software \"AS IS\" and \"AS AVAILABLE,\" without warranties of any kind, express or implied, including any warranty of merchantability, fitness for a particular purpose, accuracy or non-infringement, to the fullest extent the law allows.",
        "Calculations, estimates, prices, yields, schedules and other outputs of the Beta Software, including outputs of its artificial intelligence features, may be wrong. The Recipients are solely responsible for checking them before relying on them in their business.",
      ],
    },
    {
      h: "12. Limitation of AMBIT's Liability",
      p: [
        "To the fullest extent the law allows, AMBIT will not be liable to any Recipient for any indirect, incidental, special, consequential, exemplary or punitive damages, or for lost profits, revenue, data or business, arising out of the Beta Program or the Beta Software, and AMBIT's total liability arising out of the Beta Program or this Agreement will not exceed one hundred dollars ($100). This Section does not limit any Recipient's liability for breach of its confidentiality obligations.",
      ],
    },
    {
      h: "13. The Company's Business Data",
      p: [
        "The business data the Company enters into the Beta Software, such as its customers, leads, jobs, schedules and costs, remains the Company's data. AMBIT will use it to provide, support, secure and improve the Beta Software and AMBIT's services, will keep it confidential, and will not sell it. AMBIT may create and use aggregated or de-identified information that does not identify the Company or its customers.",
      ],
    },
    {
      h: "14. Duration",
      p: [
        "This Agreement begins on the Effective Date and continues until AMBIT ends it in writing. The Recipients' confidentiality obligations continue during the Beta Program and for five (5) years after the Beta Program ends or the Recipient's access ends, whichever is later. For any Confidential Information that is a trade secret under applicable law, the obligations continue for as long as it remains a trade secret.",
      ],
    },
    {
      h: "15. Return and Destruction",
      p: [
        "When the Beta Program ends, when a Recipient's access ends, or whenever AMBIT asks, each Recipient will immediately stop using the Beta Software, return or permanently destroy all Confidential Information in its possession or control (including any copies, notes, images or recordings, whether or not they were allowed), and confirm in writing within five (5) business days that it has done so.",
      ],
    },
    {
      h: "16. Monitoring and Protection Measures",
      p: [
        "The Recipients acknowledge that AMBIT may log and monitor use of the Beta Software, including sign-ins, devices, locations and activity, and may add visible or hidden markings to the Beta Software that identify the account viewing it, in order to protect its Confidential Information and investigate any unauthorized disclosure. The Recipients consent to this monitoring.",
      ],
    },
    {
      h: "17. Suspension and End of Access",
      p: [
        "AMBIT may suspend, limit or end any Recipient's access to the Beta Software, or end the Beta Program, at any time, for any reason or no reason, with or without notice. Ending access does not end any Recipient's obligations under this Agreement.",
        "AMBIT has no obligation to release the Beta Software, to make it available after the Beta Program, or to offer it to any Recipient on any particular terms.",
      ],
    },
    {
      h: "18. Remedies",
      p: [
        "The Recipients agree that any actual or threatened breach of this Agreement would cause AMBIT immediate and irreparable harm for which money damages would not be an adequate remedy. AMBIT will therefore be entitled to a temporary restraining order, preliminary and permanent injunctions, specific performance and other equitable relief to prevent or stop any breach, without having to prove actual damages and without posting a bond or other security, in addition to every other remedy available to it.",
        "Any breach of this Agreement may subject the responsible Recipients to the full extent of the penalties, damages and remedies that the law allows, including actual damages, the Recipient's profits or other unjust enrichment, exemplary damages where permitted, and remedies for misappropriation of trade secrets under the Texas Uniform Trade Secrets Act, the federal Defend Trade Secrets Act and other applicable law.",
        "The Company and the Signer are jointly and severally liable for any breach by either of them or by anyone they gave access to. The Recipients will pay AMBIT's reasonable attorneys' fees, expert fees and court costs incurred in enforcing this Agreement.",
        "The Recipients will defend, indemnify and hold harmless AMBIT and its owners, officers, employees and agents from all claims, losses, damages and expenses arising out of any breach of this Agreement by a Recipient or by anyone a Recipient gave access to.",
      ],
    },
    {
      h: "19. Effect on the Company's AMBIT Customer Account",
      p: [
        `The Recipients acknowledge that ${co}'s customer relationship with AMBIT, including its AMBIT Intelligence account, its ordering and pricing, any credit line or payment terms, any special or promotional pricing, and its access to AMBIT's online store, product documents, technical bulletins and AMBIT Academy (together, the "AMBIT Account"), is a privilege that AMBIT extends in its discretion.`,
        "Any breach of this Agreement by the Company, the Signer or anyone they gave access to, including any screenshot, screen recording, photograph, redistribution or other unauthorized disclosure of the Beta Software, may result, in AMBIT's sole discretion and in addition to every other remedy available to AMBIT, in the immediate suspension or permanent termination of the AMBIT Account and of every login connected to it, the withdrawal of any pricing, credit line or payment terms, and AMBIT's refusal to do further business with the Company.",
        "Any suspension or termination of the AMBIT Account does not release the Recipients from any amount they owe AMBIT, which becomes immediately due, or from any obligation under this Agreement.",
      ],
    },
    {
      h: "20. Governing Law and Venue",
      p: [
        "This Agreement is governed by the laws of the State of Texas, without regard to its conflict of laws rules. Each party agrees that the state and federal courts located in Tarrant County, Texas have exclusive jurisdiction over any dispute arising out of or relating to this Agreement, and consents to personal jurisdiction and venue there, except that AMBIT may seek injunctive or other equitable relief in any court of competent jurisdiction.",
      ],
    },
    {
      h: "21. Authority",
      p: [
        "The Signer represents that he or she has read this entire Agreement, understands it, and is at least eighteen (18) years old. If the Signer is signing for the Company, the Signer represents that he or she is authorized to bind the Company to this Agreement. If the Signer is not authorized, the Signer is personally bound by every obligation of the Company.",
      ],
    },
    {
      h: "22. Electronic Signature and Records",
      p: [
        "The Recipients consent to signing this Agreement electronically and to receiving it and all related notices electronically, under the federal Electronic Signatures in Global and National Commerce Act and the Texas Uniform Electronic Transactions Act. AMBIT will keep an electronic record of this Agreement, the Signer's signature, the date and time of signing and the device information used to sign, and that record is admissible as evidence of this Agreement to the same extent as a signed paper original.",
      ],
    },
    {
      h: "23. General Terms",
      p: [
        "This Agreement is the entire agreement between the parties about its subject and replaces any earlier understanding about it, but it does not replace or reduce any other confidentiality obligation a Recipient owes AMBIT under any other agreement; where two obligations overlap, the one that better protects AMBIT applies.",
        "If any part of this Agreement is found unenforceable, that part will be enforced to the maximum extent permitted and the rest of the Agreement remains in full effect. A failure or delay by AMBIT in enforcing any part of this Agreement is not a waiver. Any change to this Agreement must be in writing and accepted by AMBIT.",
        "No Recipient may assign or transfer this Agreement or any right under it. AMBIT may assign this Agreement to any affiliate or successor. This Agreement benefits and binds the parties and their heirs, successors and permitted assigns. Headings are for convenience only, and \"including\" means \"including without limitation.\"",
      ],
    },
    {
      h: "24. Acknowledgment",
      p: [
        "BY CHECKING THE BOX AND SIGNING BELOW, THE SIGNER CONFIRMS THAT HE OR SHE HAS READ THIS ENTIRE AGREEMENT, UNDERSTANDS IT, AND AGREES TO BE BOUND BY IT PERSONALLY AND ON BEHALF OF THE COMPANY, INCLUDING THE PROHIBITION ON SCREENSHOTS, SCREEN RECORDINGS AND ANY SHARING OF THE BETA SOFTWARE, THE REQUIREMENT THAT EVERY OTHER USER RECEIVE A SEPARATE INVITATION AND SIGN THIS AGREEMENT BEFORE RECEIVING A SUB-USER ACCOUNT, AND THE POSSIBLE TERMINATION OF THE COMPANY'S AMBIT ACCOUNT FOR ANY BREACH.",
      ],
    },
  ];
}

/** The exact words a person signs (what the fingerprint is made from). */
export function ndaText(company: string): string {
  return [NDA_TITLE, `Version ${NDA_VERSION}`, ...ndaSections(company).flatMap((s) => [s.h, ...s.p])].join("\n\n");
}
