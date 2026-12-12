import type { ExtractedEntity } from '../../src/types/graphrag.ts';

const LEGAL_ROLES = [
  'Distributor',
  'Supplier',
  'Licensor',
  'Licensee',
  'Franchisee',
  'Franchisor',
  'Manufacturer',
  'Permitted Assignee',
  'Affiliates',
  'Affiliate',
  'Vendor',
  'Purchaser',
  'Seller',
  'Buyer',
  'Disclosing Party',
  'Receiving Party',
  'Customer',
  'Subcontractor',
  'Company',
];

const JURISDICTIONS = [
  'Delaware',
  'New York',
  'California',
  'Texas',
  'Nevada',
  'Florida',
  'Illinois',
  'Massachusetts',
  'United States',
  'England',
  'Wales',
  'Singapore',
  'India',
  'Hyderabad',
];

const LEGAL_TERMS = [
  'Territory',
  'Software',
  'Trade Marks',
  'Confidential Information',
  'Intellectual Property',
  'Closing Date',
  'Effective Date',
  'Section 1060 Consideration',
  'Force Majeure',
  'Permitted Assignee',
];

function normalizeEntityId(name: string, type: ExtractedEntity['type']): string {
  return `${type}:${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
}

export function extractLegalEntities(text: string): ExtractedEntity[] {
  const seen = new Map<string, ExtractedEntity>();

  const addEntity = (name: string, type: ExtractedEntity['type']) => {
    const cleaned = name.trim().replace(/[.,;:]+$/, '');
    if (cleaned.length < 2) return;
    const id = normalizeEntityId(cleaned, type);
    if (!seen.has(id)) {
      seen.set(id, { id, name: cleaned, type });
    }
  };

  // 1. Organizations (Inc., Corp., LLC, Ltd., L.P., Co.)
  const orgRegex =
    /\b([A-Z][A-Za-z0-9&'.-]+(?:,?\s+[A-Z][A-Za-z0-9&'.-]+){0,4},?\s+(?:Inc\.?|Corp\.?|Corporation|LLC|Ltd\.?|Limited|L\.P\.|LLP|Company|Solutions|Technologies))/g;
  for (const match of text.matchAll(orgRegex)) {
    addEntity(match[1], 'ORG');
  }

  // 2. Contractual Roles
  for (const role of LEGAL_ROLES) {
    const regex = new RegExp(`\\b${role.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (regex.test(text)) {
      addEntity(role, 'ROLE');
    }
  }

  // 3. Monetary amounts & percentages
  const moneyRegex =
    /(?:\$\s?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?(?:\s*(?:million|billion|thousand))?|\b\d+(?:\.\d+)?%\b|\bUSD\s?\d[\d,]*(?:\.\d{2})?)/gi;
  for (const match of text.matchAll(moneyRegex)) {
    addEntity(match[0], 'MONEY');
  }

  // 4. Dates & notice durations
  const dateRegex =
    /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}\b|\b\d{1,3}[-\s](?:day|days|month|months|year|years)\b/gi;
  for (const match of text.matchAll(dateRegex)) {
    addEntity(match[0], 'DATE');
  }

  // 5. Jurisdictions
  for (const jur of JURISDICTIONS) {
    const regex = new RegExp(`\\b${jur}\\b`, 'i');
    if (regex.test(text)) {
      addEntity(jur, 'JURISDICTION');
    }
  }

  // 6. Key Legal Terms
  for (const term of LEGAL_TERMS) {
    const regex = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (regex.test(text)) {
      addEntity(term, 'TERM');
    }
  }

  return Array.from(seen.values());
}
