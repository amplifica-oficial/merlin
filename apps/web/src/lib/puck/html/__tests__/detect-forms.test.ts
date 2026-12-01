// @vitest-environment happy-dom
import {describe, expect, it} from 'vitest';

import {stripImportIds, withMerlinForm} from '../import/attach-form';
import {applyDraftToFormHtml, bindHtmlForms, draftsFromDetected} from '../import/bind-forms';
import {detectHtmlForms} from '../import/detect-forms';
import {htmlToPuckData} from '../import/html-to-puck';

const STATES = [
  'Acre',
  'Alagoas',
  'Amapá',
  'Amazonas',
  'Bahia',
  'Ceará',
  'Distrito Federal',
  'Espírito Santo',
  'Goiás',
  'Maranhão',
  'Mato Grosso',
  'Mato Grosso do Sul',
  'Minas Gerais',
  'Pará',
  'Paraíba',
  'Paraná',
  'Pernambuco',
  'Piauí',
  'Rio de Janeiro',
  'Rio Grande do Norte',
  'Rio Grande do Sul',
  'Rondônia',
  'Roraima',
  'Santa Catarina',
  'São Paulo',
  'Sergipe',
  'Tocantins',
];

const LEAD_FORM = `<form id="leadForm">
  <label for="email">Email</label>
  <input id="email" name="email" type="email" placeholder="nome@email.com" required>
  <label for="nome">Nome completo</label>
  <input id="nome" name="nome" type="text" placeholder="Seu nome completo" required>
  <label for="cidade">Cidade</label>
  <input id="cidade" name="cidade-natal" type="text" required>
  <label for="estado">Estado</label>
  <select id="estado" name="estado" required>
    <option value="">Selecione</option>
    ${STATES.map(state => `<option value="${state}">${state}</option>`).join('')}
  </select>
  <button type="submit">Acesse o recurso!</button>
</form>`;

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('detectHtmlForms', () => {
  it('reads email, text, and select fields from a lead form', () => {
    const document = parse(LEAD_FORM);
    const [form] = detectHtmlForms(document);

    expect(form?.valid).toBe(true);
    expect(form?.emailLabel).toBe('Email');
    expect(form?.emailPlaceholder).toBe('nome@email.com');
    expect(form?.fields.map(field => field.key)).toEqual(['nome', 'cidade_natal', 'estado']);
    expect(form?.fields.find(field => field.key === 'cidade_natal')?.sourceName).toBe('cidade-natal');
    expect(form?.emailName).toBe('email');
    expect(form?.fields.find(field => field.key === 'estado')?.options).toEqual(STATES);
    expect(form?.fields.find(field => field.key === 'nome')).toMatchObject({
      label: 'Nome completo',
      type: 'text',
      required: true,
    });
    expect(document.querySelector('[data-merlin-field="email"]')).toBeNull();
    expect(document.querySelector('[name="cidade-natal"]')).not.toBeNull();
    expect(document.querySelector('[name="cidade_natal"]')).toBeNull();
    expect(document.querySelector('form')?.getAttribute('data-merlin-import-id')).toBe('html-form-0');
  });

  it('flags a form without an email field', () => {
    const [form] = detectHtmlForms(parse('<form><input name="nome"></form>'));
    expect(form?.valid).toBe(false);
    expect(form?.warning).toMatch(/e-mail/);
    expect(form?.fields.map(field => field.key)).toEqual(['nome']);
  });

  it('leaves extra fields unchecked past the limit of 20', () => {
    const inputs = Array.from({length: 21}, (_, index) => `<input name="campo${index}" type="text">`).join('');
    const [form] = detectHtmlForms(parse(`<form><input name="email" type="email">${inputs}</form>`));
    expect(form?.fields).toHaveLength(21);
    expect(form?.fields.filter(field => field.included)).toHaveLength(20);
    expect(form?.warning).toMatch(/20/);
  });

  it('keeps an existing Merlin form id', () => {
    const [form] = detectHtmlForms(parse('<form data-merlin-form="frm_1"><input name="email" type="email"></form>'));
    expect(form?.existingPublicId).toBe('frm_1');
    expect(form?.valid).toBe(true);
  });

  it('does not reuse the email name as a field key', () => {
    const [form] = detectHtmlForms(
      parse('<form><input name="user_email" type="email"><input name="user-email"></form>'),
    );
    expect(form?.emailName).toBe('user_email');
    expect(form?.fields.map(field => field.key)).toEqual(['user_email_2']);
  });

  it('flags a form nested inside an opaque element', () => {
    const [form] = detectHtmlForms(
      parse('<table><tr><td><form><input name="email" type="email"></form></td></tr></table>'),
    );
    expect(form?.valid).toBe(false);
    expect(form?.warning).toMatch(/não separa/);
  });

  it('groups radio buttons into one select', () => {
    const [form] = detectHtmlForms(
      parse(`<form>
        <input name="email" type="email">
        <label><input type="radio" name="plano" value="mensal"> Mensal</label>
        <label><input type="radio" name="plano" value="anual"> Anual</label>
      </form>`),
    );
    expect(form?.fields).toEqual([
      expect.objectContaining({key: 'plano', type: 'select', options: ['mensal', 'anual']}),
    ]);
  });
});

describe('htmlToPuckData forms', () => {
  it('returns detected forms and keeps the form as raw HTML', () => {
    const result = htmlToPuckData(LEAD_FORM);
    expect(result.forms).toHaveLength(1);
    expect(result.forms[0]?.fields.map(field => field.key)).toEqual(['nome', 'cidade_natal', 'estado']);
    expect(result.forms[0]?.fields.find(field => field.key === 'cidade_natal')?.sourceName).toBe('cidade-natal');
    const raw = JSON.stringify(result.data);
    expect(raw).toContain('data-merlin-import-id');
    expect(raw).toContain('cidade-natal');
    expect(raw).not.toContain('data-merlin-field');
  });

  it('rewrites names and marks ignored fields only when the draft is applied', () => {
    const imported = htmlToPuckData(LEAD_FORM);
    const detected = imported.forms[0];
    const block = imported.data.content[0] as {props: {html?: string}};
    const fields = (detected?.fields ?? []).map(field =>
      field.key === 'cidade_natal' ? {...field, included: false} : field,
    );
    const applied = applyDraftToFormHtml(block.props.html ?? '', fields, detected?.emailName);
    const document = parse(`<form>${applied}</form>`);

    expect(document.querySelector('[name="cidade_natal"]')?.hasAttribute('data-merlin-ignore')).toBe(true);
    expect(document.querySelector('[name="cidade_natal"]')?.hasAttribute('required')).toBe(false);
    expect(document.querySelector('[name="nome"]')?.hasAttribute('data-merlin-ignore')).toBe(false);
    expect(document.querySelector('[data-merlin-field="email"]')?.getAttribute('name')).toBe('email');
    expect(applied).not.toContain('cidade-natal');
  });

  it('rejects an invalid draft before creating the form', async () => {
    await expect(
      bindHtmlForms({
        data: {root: {props: {}}, content: []},
        headHtml: '',
        drafts: [
          {
            importId: 'html-form-0',
            mode: 'create',
            name: 'Lead',
            slug: 'Slug Invalido',
            successMessage: 'ok',
            redirectUrl: '',
            createSegment: false,
            fields: [
              {
                sourceName: 'cidade-natal',
                key: 'cidade-natal',
                label: 'Cidade',
                type: 'text',
                required: false,
                included: true,
              },
            ],
          },
        ],
        createdPublicIds: {},
      }),
    ).rejects.toThrow(/está inválido/);
  });

  it('drops extra select options and fills radio values when the draft is applied', () => {
    const options = Array.from({length: 43}, (_, index) => `<option value="op${index}">${index}</option>`).join('');
    const imported = htmlToPuckData(`<form>
      <input name="email" type="email">
      <select name="lista">${options}</select>
      <label><input type="radio" name="plano"> Mensal</label>
      <label><input type="radio" name="plano"> Anual</label>
    </form>`);
    const detected = imported.forms[0];
    const select = detected?.fields.find(field => field.key === 'lista');
    expect(select?.options).toHaveLength(42);
    expect(select?.optionsTruncated).toBe(true);
    expect(detected?.warning).toMatch(/saem do HTML/);
    expect(detected?.fields.find(field => field.key === 'plano')?.options).toEqual(['Mensal', 'Anual']);

    const block = imported.data.content[0] as {props: {html?: string}};
    const document = parse(
      `<form>${applyDraftToFormHtml(block.props.html ?? '', detected?.fields ?? [], detected?.emailName)}</form>`,
    );
    const values = [...document.querySelectorAll('select option')]
      .map(option => option.getAttribute('value'))
      .filter(Boolean);
    expect(values).toHaveLength(42);
    expect(values).not.toContain('op42');
    expect([...document.querySelectorAll('[name="plano"]')].map(input => input.getAttribute('value'))).toEqual([
      'Mensal',
      'Anual',
    ]);
  });

  it('renames colliding fields without merging their controls', () => {
    const imported = htmlToPuckData(
      '<form><input name="email" type="email"><input name="a-b" value="1"><input name="a_b" value="2"></form>',
    );
    const detected = imported.forms[0];
    expect(detected?.fields.map(field => field.key)).toEqual(['a_b', 'a_b_2']);
    const block = imported.data.content[0] as {props: {html?: string}};
    const document = parse(
      `<form>${applyDraftToFormHtml(block.props.html ?? '', detected?.fields ?? [], detected?.emailName)}</form>`,
    );
    expect(document.querySelector('[name="a_b"]')?.getAttribute('value')).toBe('1');
    expect(document.querySelector('[name="a_b_2"]')?.getAttribute('value')).toBe('2');
  });

  it('does not create a form that stays inside a table', async () => {
    const imported = htmlToPuckData(
      '<table><tr><td><form><input name="email" type="email"><input name="nome"></form></td></tr></table>',
    );
    expect(imported.forms[0]?.valid).toBe(false);
    const draft = draftsFromDetected(imported.forms, 'Página')[0];
    const result = await bindHtmlForms({
      data: imported.data,
      headHtml: '',
      drafts: [{...draft!, mode: 'create'}],
      createdPublicIds: {},
    });
    expect(result.createdPublicIds).toEqual({});
    expect(result.warning).toMatch(/bloco/);
    expect(JSON.stringify(result.data)).not.toContain('data-merlin-import-id');
    expect(JSON.stringify(stripImportIds(imported.data))).not.toContain('data-merlin-import-id');
  });

  it('drops an unsafe generated success element', () => {
    const linked = withMerlinForm(
      {html: '<p data-merlin-error hidden></p>', attributes: []},
      'frm_public',
      'Pronto',
      '<p data-merlin-success hidden><iframe src="https://evil.test"></iframe></p><p data-merlin-error hidden></p>',
    );
    expect(String(linked.html)).not.toContain('iframe');
    expect(String(linked.html)).toContain('Pronto');
  });

  it('attaches the Merlin form id and drops the import marker', () => {
    const imported = htmlToPuckData('<form><input name="email" type="email"><input name="nome"></form>');
    const block = imported.data.content[0] as {props: Record<string, unknown>};
    const linked = withMerlinForm(block.props, 'frm_public', 'Pronto');
    const page = stripImportIds({
      ...imported.data,
      content: [{...imported.data.content[0], props: linked}],
    });
    const saved = JSON.stringify(page);
    expect(saved).toContain('frm_public');
    expect(saved).toContain('data-merlin-success');
    expect(saved).not.toContain('data-merlin-import-id');
  });
});
