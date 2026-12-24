import { isSafeHttpUrl } from '../utils/crypto.js';

export interface ScamAnalysisResult {
  score: number; // 0 = low risk, 100 = high risk
  warnings: string[];
  disclaimer: string;
}

const PAYMENT_PATTERNS = [
  /registration fee/i,
  /security deposit/i,
  /pay\s+(?:a|to)\s+fee/i,
  /training fee/i,
  /buy equipment.*upfront/i,
  /wire transfer/i,
  /western union/i,
  /cryptocurrency payment/i,
  /gift card/i,
];

const SENSITIVE_PII_PATTERNS = [
  /send\s+(?:your\s+)?(?:ssn|social security|aadhaar|pan card|bank account|credit card)/i,
  /whatsapp\s+only/i,
  /telegram\s+only/i,
  /dm\s+on\s+telegram/i,
];

const UNREALISTIC_PATTERNS = [
  /earn\s+\$?\d{4,}\s+per\s+day/i,
  /guaranteed\s+job/i,
  /no\s+interview\s+required/i,
  /instant\s+offer/i,
  /work\s+1\s+hour\s+daily/i,
];

const SUSPICIOUS_TLDS = ['.xyz', '.top', '.click', '.loan', '.zip', '.mov', '.tk', '.ml'];

export function analyzeJobScamRisk(input: {
  title: string;
  companyName: string;
  description: string;
  applyUrl: string;
  salaryMin?: number | null;
  salaryMax?: number | null;
  deadlineAt?: string | null;
}): ScamAnalysisResult {
  const warnings: string[] = [];
  let score = 0;

  if (!isSafeHttpUrl(input.applyUrl) && !input.applyUrl.startsWith('/api/mock-portal')) {
    score += 40;
    warnings.push('Application URL uses an unusual or unsafe protocol.');
  } else if (input.applyUrl.startsWith('http://') && !input.applyUrl.includes('localhost')) {
    score += 20;
    warnings.push('Application portal does not use HTTPS encryption.');
  }

  try {
    if (input.applyUrl.startsWith('http')) {
      const host = new URL(input.applyUrl).hostname.toLowerCase();
      if (SUSPICIOUS_TLDS.some((tld) => host.endsWith(tld))) {
        score += 25;
        warnings.push(`Application link uses a frequently abused domain extension (${host}).`);
      }
      if (/(docs\.google\.com\/forms|forms\.gle|bit\.ly|tinyurl\.com)/i.test(input.applyUrl)) {
        score += 20;
        warnings.push('Application uses a shortened link or third-party form instead of an official career portal.');
      }
    }
  } catch {
    // Ignore URL parse error already handled
  }

  const text = `${input.title}\n${input.description}`;

  for (const pat of PAYMENT_PATTERNS) {
    if (pat.test(text)) {
      score += 35;
      warnings.push('Listing mentions upfront payments, fees, or deposits.');
      break;
    }
  }

  for (const pat of SENSITIVE_PII_PATTERNS) {
    if (pat.test(text)) {
      score += 25;
      warnings.push('Listing asks for sensitive personal/financial info or off-platform messaging (WhatsApp/Telegram).');
      break;
    }
  }

  for (const pat of UNREALISTIC_PATTERNS) {
    if (pat.test(text)) {
      score += 20;
      warnings.push('Listing contains unusually aggressive or guaranteed-income claims.');
      break;
    }
  }

  if (input.salaryMax && input.salaryMax > 900000 && /intern|fresher|entry|junior/i.test(input.title)) {
    score += 20;
    warnings.push('Listed salary appears unusually high for an entry-level or internship role.');
  }

  if (input.deadlineAt && new Date(input.deadlineAt).getTime() < Date.now()) {
    score += 10;
    warnings.push('Application deadline appears to have passed.');
  }

  return {
    score: Math.min(100, score),
    warnings,
    disclaimer: 'Automated warning signals are heuristic estimates and may produce false positives or miss risks. Always verify the employer independently.',
  };
}
