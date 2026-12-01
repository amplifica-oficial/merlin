import {createOpenAI} from '@ai-sdk/openai';
import {sanitizeFormFeedback} from '@merlin/shared';
import {generateText} from 'ai';

import {OPENAI_API_KEY, OPENAI_MODEL} from '../app/constants.js';

import {isLandingAiEnabled} from './LandingPageAiService.js';

export async function generateFormFeedback(input: {
  formHtml: string;
  css: string;
  successMessage: string;
}): Promise<{html: string; usedFallback: boolean}> {
  if (!isLandingAiEnabled()) {
    return sanitizeFormFeedback('', input.successMessage);
  }

  try {
    const openai = createOpenAI({apiKey: OPENAI_API_KEY});
    const result = await generateText({
      model: openai(OPENAI_MODEL),
      maxOutputTokens: 800,
      prompt: [
        'You style two hidden HTML feedback elements so they match an existing landing page.',
        'Return ONLY two elements and nothing else. No markdown, no explanation, no script.',
        'The first element must include the attribute data-merlin-success and the hidden attribute.',
        'The second element must include the attribute data-merlin-error and the hidden attribute.',
        'Use the page colors, font, and spacing. Do not restyle the form itself.',
        `Success text: ${input.successMessage || 'Inscrição confirmada.'}`,
        'The error element can be empty. It is filled later.',
        'Page CSS:',
        input.css.slice(0, 8_000),
        'Form HTML:',
        input.formHtml.slice(0, 8_000),
      ].join('\n'),
    });
    return sanitizeFormFeedback(result.text, input.successMessage);
  } catch {
    return sanitizeFormFeedback('', input.successMessage);
  }
}
