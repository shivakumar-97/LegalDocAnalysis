import type { BenchmarkReport } from '../../src/types/graphrag.ts';

export interface SeedContractSpec {
  id: string;
  title: string;
  filename: string;
  split: 'train' | 'val' | 'test';
  pageCount: number;
  rawText: string;
}

export const CUAD_SEED_CONTRACTS: SeedContractSpec[] = [
  {
    id: 'FuseMedicalInc_20190321_10-K_EX-10.43_11575454_EX-10.43_Distributor Agreement',
    title: 'FuseMedicalInc Distributor Agreement (EX-10.43)',
    filename: 'FuseMedicalInc_20190321_10-K_EX-10.43.pdf',
    split: 'test',
    pageCount: 18,
    rawText: `
1.1 Parties and Appointment.
This Distributor Agreement is entered into as of March 21, 2019 by and between Fuse Medical, Inc. ("Supplier") and Maxim Surgical LLC ("Distributor"), together with their respective Affiliates.

2.1 Territory and Exclusivity.
Subject to the terms of this Agreement, Supplier hereby grants to Distributor an exclusive right to market, promote, and distribute the Products within the Territory (Texas, Delaware, and New York), and Supplier shall not appoint any competing third-party distributor in the Territory during the Initial Term.

3.1 Distributor Obligations and Anti-Assignment.
The Distributor shall not assign, transfer, mortgage, charge, declare a trust of or otherwise deal in any manner with this agreement or any of its rights and obligations hereunder, except to a Permitted Assignee with prior written consent of Supplier.

3.2 Subcontracting and Sublicensing Restrictions.
The Distributor must not sub-contract or delegate any of its obligations under this Agreement to any third party or agent, and must not sub-license, transfer, or otherwise deal with the rights of use of the Trade Marks granted under this Agreement.

4.1 Minimum Purchase Commitment.
Distributor agrees to satisfy an annual minimum purchase commitment of $1,250,000 USD during each contract year; failure to achieve 85% of such minimum purchase requirement shall entitle Supplier to convert the Territory to non-exclusive.

5.1 Non-Compete Covenant.
During the Term and for a period of 2 years following expiration or termination, Distributor shall not directly or indirectly engage in any competing business or manufacture, distribute, or solicit customers for products competitive with Supplier's Products in the Territory.

6.1 Termination Without Cause.
Without affecting any other rights that it may be entitled to, the Supplier may give notice in writing to the Distributor terminating this Agreement immediately or upon 60-day written notice if Distributor undergoes a Change of Control or breaches material obligations.

7.1 Indemnification and Uncapped Liability.
Distributor shall indemnify, defend, and hold harmless Supplier and its Affiliates from all losses, damages, claims, liabilities, and expenses without limitation arising out of Distributor's unauthorized representations, negligence, or breach of compliance obligations.

8.1 Audit Rights.
Supplier shall have the right to audit and inspect the books and records of Distributor once per calendar year upon 15 days prior written notice during normal business hours.

9.1 Governing Law.
This Agreement shall be governed by and construed in accordance with the laws of the State of Delaware, without regard to conflict of law principles.
`,
  },
  {
    id: 'rathgibson0303088kex101',
    title: 'RathGibson Asset Purchase Agreement (EX-10.1)',
    filename: 'rathgibson0303088kex101.pdf',
    split: 'test',
    pageCount: 42,
    rawText: `
1.1 Parties and Transaction.
This Asset Purchase Agreement is dated as of March 3, 2008 by and between RathGibson, Inc. ("Seller") and Greenville Tube Company LLC ("Buyer"), with respect to the manufacturing facility in Delaware.

1.5 Allocation of Section 1060 Consideration.
Section 1.5 (such allocation, the "Allocation"). For purposes of calculating the Section 1060 Consideration, the amounts, as of the Closing Date, of the acquired assets, inventory, and assumed liabilities shall be allocated in accordance with Schedule 1.5 and finalized within 60 days after the Closing Date.

3.2 Cap On Liability and Basket.
Notwithstanding anything to the contrary herein, Seller's aggregate liability for indemnification claims under Section 7.2 shall not exceed $5,000,000 USD, provided that breaches involving fraud or uncapped liability for environmental claims shall not be limited by such cap.

4.4 Non-Compete and Non-Solicitation.
For a period of 3 years following the Closing Date, Seller and its Affiliates shall not directly or indirectly engage in any competing specialty tubing business in the United States or solicit any customer or employee of the acquired business.

5.1 Audit Rights and Tax Records.
Buyer and Seller shall retain all tax and accounting books and records for 7 years and grant reasonable audit rights to inspect such records upon 10 days written notice.

6.2 Warranty Duration and Survival.
Seller warrants that all transferred equipment operates in material compliance for a warranty period of 12 months following the Closing Date, after which all implied warranties of merchantability are disclaimed.

7.1 Indemnification Obligations.
Seller shall indemnify and hold harmless Buyer and its Affiliates against all losses, damages, claims, liabilities arising out of Excluded Liabilities, pre-closing tax obligations, or breach of representations.

8.1 Governing Law and Venue.
This Agreement shall be governed by and construed in accordance with the laws of the State of New York, and the parties submit to the exclusive jurisdiction of state and federal courts in New York.

9.11 Assignment.
Neither this Agreement nor any of any party's rights or obligations hereunder may be assigned or delegated, in whole or in part, by operation of law or otherwise, without the prior written consent of the other party, except to a Permitted Assignee in connection with a Change of Control.

10.2 Notices.
All notices, requests, and demands hereunder shall be in writing and delivered to the notice address specified on the signature page.
`,
  },
  {
    id: 'Bravatek_Solutions_Distributor_Agreement',
    title: 'Bravatek Solutions Enterprise Distributor Agreement',
    filename: 'Bravatek_Solutions_Distributor_Agreement.pdf',
    split: 'test',
    pageCount: 16,
    rawText: `
1.1 Agreement Parties and Effective Date.
This Enterprise Distributor Agreement is made and entered into as of June 15, 2021 by and between Bravatek Solutions, Inc. ("Supplier") and Apex Federal Technologies Corp. ("Distributor") for the United States federal Territory.

2.1 Exclusivity and Territory Rights.
Supplier hereby grants Distributor an exclusive license and appointment to resell Supplier's cybersecurity Software within the federal Territory, subject to Distributor maintaining active partner certification.

3.1 Termination for Convenience.
Either party may terminate this Agreement for convenience without cause by providing 60-day non-cause written notice to the other party; provided that termination shall not affect accrued payment obligations.

4.1 Non-Compete and Non-Solicit Restrictions.
During the Term and for 2 years after termination, Distributor shall not engage in any competing cybersecurity distribution and shall not solicit any customer or employee of Bravatek Solutions, Inc.

5.1 Limitation of Liability.
In no event shall either party be liable for any consequential, incidental, or punitive damages, and aggregate liability under this Agreement shall not exceed the total fees paid by Distributor in the preceding 12 months.

6.1 Post-Termination Transition Services.
Upon termination or expiration, Distributor shall immediately cease use of Trade Marks, return all Confidential Information within 15 days, and cooperate on post-termination customer transition for 30 days.

7.1 Insurance Requirements.
Distributor shall maintain commercial general liability insurance and cyber liability insurance coverage of at least $2,000,000 USD per occurrence and furnish a certificate of insurance annually.

8.1 Governing Law.
This Agreement shall be governed by the laws of the State of Texas.
`,
  },
  {
    id: 'LIMEENERGYCO_09_09_1999-EX-10-DISTRIBUTOR',
    title: 'Lime Energy Co. Regional Distributor Agreement (EX-10)',
    filename: 'LIMEENERGYCO_09_09_1999-EX-10-DISTRIBUTOR.pdf',
    split: 'val',
    pageCount: 22,
    rawText: `
1.1 Parties and Effective Date.
This Regional Distributor Agreement is entered into on September 9, 1999 by and between Lime Energy Co. ("Manufacturer") and Midwest Energy Partners LLC ("Distributor").

2.1 Volume Restriction and Minimum Commitment.
Distributor commits to a minimum annual purchase requirement of $750,000 USD in energy efficiency hardware, subject to a maximum volume restriction of 5,000 units per quarter unless Manufacturer approves expansion in writing.

3.1 Right of First Refusal (ROFR).
Before Manufacturer appoints any additional distributor in adjacent Territory states, Manufacturer grants Distributor a 30-day right of first refusal (ROFR) to match third-party distribution terms.

4.1 Renewal Term and Notice.
This Agreement shall automatically renew for successive 1 year renewal periods unless either party provides at least 90 days prior written notice before the expiration date.

5.1 Warranty Duration.
Manufacturer warrants that hardware products are free from defects in materials and workmanship for a warranty period of 24 months from delivery.

6.1 Audit Rights.
Manufacturer may inspect and audit the books and records of Distributor regarding Territory sales upon 10 days written notice.
`,
  },
  {
    id: 'WHITESMOKE_INC_11_08_2011-EX-10.26',
    title: 'WhiteSmoke Inc. Software License & Revenue Share (EX-10.26)',
    filename: 'WHITESMOKE_INC_11_08_2011-EX-10.26.pdf',
    split: 'train',
    pageCount: 24,
    rawText: `
1.1 Parties and Software Scope.
This Software License and Revenue Sharing Agreement is dated November 8, 2011 between WhiteSmoke, Inc. ("Licensor") and Global Digital Distribution Ltd. ("Licensee").

2.1 Non-Transferable License Grant.
Licensor hereby grants Licensee a non-exclusive, non-transferable, non-sublicensable license to distribute the Software solely to end-user customers in the designated Territory.

3.1 Revenue and Profit Sharing.
Licensee shall pay Licensor revenue sharing royalties of 35% of Net Collected Revenue on a monthly basis, reconciled within 15 days after month-end, with late balances accruing 1.5% monthly interest.

4.1 IP Ownership Assignment.
Licensee hereby assigns all right, title, and interest in any localized derivatives, translations, or modifications to the Software as work made for hire, which shall vest exclusively in Licensor.

5.1 Indemnification and Cap On Liability.
Licensor's aggregate liability for third-party IP infringement claims shall not exceed $500,000 USD, whereas Licensee provides uncapped liability indemnification for unauthorized Software redistribution.

6.1 Publicity.
Neither party shall issue a press release or public announcement regarding this Agreement without prior written approval.
`,
  },
  {
    id: 'LohaCompanyltd_20191209_F-1_EX-10.1',
    title: 'Loha Company Ltd. Supply & Franchise Agreement (EX-10.1)',
    filename: 'LohaCompanyltd_20191209_F-1_EX-10.1.pdf',
    split: 'train',
    pageCount: 19,
    rawText: `
1.1 Parties and Franchise Appointment.
This Supply and Franchise Agreement is entered into as of December 9, 2019 between Loha Company Ltd. ("Supplier") and Metro Retail Franchisee Corp. ("Franchisee").

2.1 Change of Control and Anti-Assignment.
Any Change of Control of Franchisee involving acquisition of more than 50% of voting equity shall be deemed a prohibited assignment unless Supplier provides prior written consent.

3.1 Liquidated Damages for Early Termination.
If Franchisee terminates this Agreement prior to the Expiration Date without cause, Franchisee shall pay liquidated damages equal to 6 months of average supply fees as an early termination fee.

4.1 Insurance and Compliance.
Franchisee shall maintain commercial general liability insurance coverage of $1,000,000 USD naming Supplier and its Affiliates as additional insureds.

5.1 Governing Law.
This Agreement is governed by the laws of Singapore, and disputes shall be resolved in Singapore arbitration.
`,
  },
];

export const CUAD_BENCHMARK_BASE = {
  dataset: {
    name: 'Contract Understanding Atticus Dataset (CUAD)',
    totalContracts: 510,
    totalAnnotations: 28031,
    labeledPositiveClauses: 13823,
    negativeQueries: 14208,
    totalCategories: 41,
    categoryBreakdown: {
      high: 12,
      medium: 14,
      low: 15,
    },
    splitCounts: {
      trainContracts: 357,
      trainClauses: 9787,
      valContracts: 76,
      valClauses: 2006,
      testContracts: 77,
      testClauses: 2030,
    },
    wordCountStats: {
      median: 31.0,
      mean: 40.7,
      max: 479,
      skewness: 2.47,
      kurtosis: 10.68,
    },
  },
  bilstmPerformance: {
    testSetSize: 1963,
    overallAccuracy: 86.65,
    macroF1: 0.8611,
    weightedF1: 0.8658,
    perClass: [
      { riskClass: 'Low' as const, precision: 0.98, recall: 0.96, f1Score: 0.97, support: 723 },
      { riskClass: 'Medium' as const, precision: 0.8, recall: 0.82, f1Score: 0.81, support: 639 },
      { riskClass: 'High' as const, precision: 0.81, recall: 0.8, f1Score: 0.8, support: 601 },
    ],
    // Confusion matrix rows = Actual [Low, Medium, High], cols = Predicted [Low, Medium, High] (Fig 4.10)
    confusionMatrix: [
      [697, 18, 8],
      [10, 526, 103],
      [7, 116, 478],
    ],
    modelComparison: [
      {
        approach: 'Bi-LSTM + GraphRAG (Proposed)',
        year: 2026,
        dataset: 'CUAD',
        precision: 0.86,
        recall: 0.86,
        f1Score: 0.8611,
        accuracy: 86.65,
      },
      {
        approach: 'Legal-BERT',
        year: 2026,
        dataset: 'Legal Contract Clauses',
        precision: 0.87,
        recall: 0.84,
        f1Score: 0.85,
        accuracy: 85.0,
      },
      {
        approach: 'BERT-based Risk Classification',
        year: 2022,
        dataset: 'Construction Specs',
        precision: 0.83,
        recall: 0.83,
        f1Score: 0.83,
        accuracy: 83.0,
      },
      {
        approach: 'Legal-T5 + Law-GPT + K-Means',
        year: 2025,
        dataset: 'CUAD',
        precision: 0.85,
        recall: 0.77,
        f1Score: 0.8,
        accuracy: 80.0,
      },
    ],
  },
  riskMultipliers: {
    HIGH: 1.2,
    MEDIUM: 1.05,
    LOW: 0.9,
  },
} satisfies Omit<BenchmarkReport, 'liveCorpusStats'>;
