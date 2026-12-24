import { generateAIText } from './aiEngine.js';
import type { InterviewEventRecord } from '../types.js';

export interface PrepQuestion {
  category: 'technical' | 'hr' | 'system_design' | 'coding';
  question: string;
  guidance: string;
}

export async function generateInterviewPrep(input: {
  company: string;
  role: string;
  skills: string[];
}): Promise<{
  roadmap: string[];
  questions: PrepQuestion[];
  ethicsNote: string;
}> {
  const aiText = await generateAIText({
    systemPrompt: 'You are an interview coach helping a candidate prepare ethically BEFORE an interview or assessment. Never assist in live cheating.',
    userPrompt: `Provide 4 concise preparation steps and 4 practice interview questions (technical, coding, HR) for a ${input.role} role at ${input.company}. Candidate skills: ${input.skills.join(', ') || 'General SWE'}.`,
    maxTokens: 700,
  });

  const baseQuestions: PrepQuestion[] = [
    {
      category: 'technical',
      question: `Walk through the architecture of a project you built using ${input.skills[0] || 'your primary stack'} and explain one key trade-off.`,
      guidance: 'Cover requirements, architecture, bottlenecks, and measurable outcome.',
    },
    {
      category: 'coding',
      question: 'Given an array of integers and a target sum, find indices of two numbers that add up to target in O(n) time.',
      guidance: 'Use a hash map to track complements; discuss time and space complexity.',
    },
    {
      category: 'system_design',
      question: `How would you design a reliable notification delivery service for ${input.company || 'a high-traffic platform'}?`,
      guidance: 'Discuss queues, retries with exponential backoff, idempotency, and dead-letter queues.',
    },
    {
      category: 'hr',
      question: `Why are you interested in the ${input.role} role at ${input.company}?`,
      guidance: 'Connect verified projects and skills to the company product and role responsibilities.',
    },
  ];

  const roadmap = [
    `Day 1–2: Research ${input.company}'s core products, engineering blog, and role expectations.`,
    `Day 3–5: Practice DSA patterns (arrays, hash maps, trees, graphs, dynamic programming).`,
    `Day 6–7: Review core fundamentals in ${(input.skills.slice(0, 4).join(', ')) || 'data structures, databases, and APIs'}.`,
    `Day 8–9: Run a mock behavioral & technical interview using the STAR method.`,
  ];

  if (aiText) {
    return {
      roadmap,
      questions: [
        ...baseQuestions,
        { category: 'technical', question: 'AI-Suggested Focus Notes', guidance: aiText },
      ],
      ethicsNote: 'JobPilot AI supports ethical preparation only and does not assist in completing live employer assessments.',
    };
  }

  return {
    roadmap,
    questions: baseQuestions,
    ethicsNote: 'JobPilot AI supports ethical preparation only and does not assist in completing live employer assessments.',
  };
}

export function generateIcsCalendar(event: InterviewEventRecord): string {
  const start = event.scheduled_at ? new Date(event.scheduled_at) : new Date(Date.now() + 86400000);
  const end = new Date(start.getTime() + (event.duration_minutes || 60) * 60000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//JobPilot AI//Interview Calendar//EN',
    'BEGIN:VEVENT',
    `UID:${event.id}@jobpilot.ai`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${event.company_name} — ${event.role_title} (${event.round_type})`,
    `DESCRIPTION:${(event.notes || 'Interview reminder from JobPilot AI').replace(/\n/g, '\\n')}`,
    event.meeting_url ? `LOCATION:${event.meeting_url}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');
}
