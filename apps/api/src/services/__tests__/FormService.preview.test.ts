import {beforeEach, describe, expect, it} from 'vitest';

import {factories, getPrismaClient} from '../../../../../test/helpers';
import {FormService} from '../FormService.js';
import {LandingPageService} from '../LandingPageService.js';

function uniqueSlug(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe('FormService preview dry-run', () => {
  const prisma = getPrismaClient();
  let projectId: string;

  beforeEach(async () => {
    const {project} = await factories.createUserWithProject();
    projectId = project.id;
  });

  it('validates a preview submission without creating a contact', async () => {
    const form = await FormService.create(projectId, {
      name: 'Lead',
      slug: uniqueSlug('lead'),
      fields: [{key: 'nome', label: 'Nome', type: 'text', required: true}],
      settings: {successMessage: 'Pronto', redirectUrl: 'https://example.com/obrigado'},
    });
    const page = await LandingPageService.create(projectId, {
      name: 'Page',
      slug: uniqueSlug('page'),
      kind: 'HTML',
      published: false,
      settings: {},
      data: {
        root: {props: {}},
        content: [
          {
            type: 'HtmlRaw',
            props: {
              tag: 'form',
              attributes: [{name: 'data-merlin-form', value: form.publicId}],
              html: '',
            },
          },
        ],
      },
    });

    const {token} = await LandingPageService.createPreviewToken(projectId, page.id);
    const preview = await LandingPageService.getPreviewConfig(token);
    expect(preview.name).toBe('Page');
    expect(preview.kind).toBe('HTML');

    const result = await FormService.submit(
      form.publicId,
      {email: 'preview@exemplo.com', data: {nome: 'Ada'}},
      '127.0.0.1',
      token,
    );
    expect(result).toEqual({
      success: true,
      redirectUrl: 'https://example.com/obrigado',
      successMessage: 'Pronto',
    });

    const contact = await prisma.contact.findFirst({where: {projectId, email: 'preview@exemplo.com'}});
    expect(contact).toBeNull();
    const stored = await prisma.form.findFirst({where: {id: form.id}});
    expect(stored?.submissions).toBe(0);
  });

  it('rejects an expired preview token before writing anything', async () => {
    const form = await FormService.create(projectId, {
      name: 'Lead',
      slug: uniqueSlug('lead'),
      fields: [],
      settings: {},
    });

    await expect(
      FormService.submit(form.publicId, {email: 'preview@exemplo.com'}, '127.0.0.1', 'missing-token'),
    ).rejects.toMatchObject({code: 403});

    const contact = await prisma.contact.findFirst({where: {projectId, email: 'preview@exemplo.com'}});
    expect(contact).toBeNull();
  });
});
