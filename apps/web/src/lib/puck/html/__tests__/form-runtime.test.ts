// @vitest-environment happy-dom
import {afterEach, describe, expect, it, vi} from 'vitest';

import {FORM_REDIRECT_COUNTDOWN_SECONDS} from '../../../../components/formPreviewShared';
import {merlinFormRuntimeScript} from '../form-runtime';

const FORM = `<form data-merlin-form="frm_1">
  <input data-merlin-field="email" name="email" type="email">
  <input name="nome" type="text">
  <input name="aceite" type="checkbox">
  <p data-merlin-success hidden>ok</p>
  <p data-merlin-error hidden></p>
  <button type="submit">Enviar</button>
</form>`;

function installHtml(html: string, previewToken?: string) {
  document.body.innerHTML = html;
  window.eval(merlinFormRuntimeScript({apiUri: 'http://api.test', previewToken}));
}

function install(previewToken?: string) {
  installHtml(FORM, previewToken);
}

function submitForm() {
  const form = document.querySelector('form');
  if (!form) {
    throw new Error('missing form');
  }
  const event = new Event('submit', {bubbles: true, cancelable: true});
  form.dispatchEvent(event);
  return form;
}

describe('merlinFormRuntimeScript', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    window.location.href = 'http://localhost/';
    document.body.innerHTML = '';
  });

  it('posts field values and blocks handlers that came with the HTML', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({success: true}),
    }));
    vi.stubGlobal('fetch', fetchMock);
    install();
    let userRan = false;
    document.querySelector('form')?.addEventListener('submit', () => {
      userRan = true;
    });

    submitForm();
    await vi.waitFor(() => expect(document.querySelector('[data-merlin-success]')?.hasAttribute('hidden')).toBe(false));

    expect(userRan).toBe(false);
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const init = call[1];
    expect(call[0]).toBe('http://api.test/forms/public/frm_1/submit');
    expect(JSON.parse(String(init.body))).toEqual({
      email: '',
      data: {nome: '', aceite: false},
      hp: '',
    });
    expect(document.querySelector('[data-merlin-success]')?.hasAttribute('hidden')).toBe(false);
  });

  it('shows the API error and does not hide the form', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        json: async () => ({error: {message: 'Campo obrigatório'}}),
      })),
    );
    install();
    submitForm();
    await vi.waitFor(() =>
      expect(document.querySelector('[data-merlin-error]')?.textContent).toBe('Campo obrigatório'),
    );
    expect(document.querySelector('[name="nome"]')?.closest('div,form')?.querySelector('[name="nome"]')).not.toBeNull();
    expect((document.querySelector('[data-merlin-error]') as HTMLElement).hidden).toBe(false);
  });

  it('shows the success message and redirects after the countdown', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({success: true, redirectUrl: 'https://example.com/obrigado'}),
      })),
    );
    install();
    const button = document.querySelector('[type="submit"]') as HTMLButtonElement;
    submitForm();
    await vi.waitFor(() =>
      expect(document.querySelector('[data-merlin-success]')?.hasAttribute('hidden')).toBe(false),
    );

    expect(window.location.href).not.toBe('https://example.com/obrigado');
    expect(button.disabled).toBe(true);

    await vi.advanceTimersByTimeAsync(FORM_REDIRECT_COUNTDOWN_SECONDS * 1000);
    expect(window.location.href).toBe('https://example.com/obrigado');
  });

  it('shows a success message that the page CSS keeps hidden', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({success: true, redirectUrl: 'https://example.com/obrigado'}),
      })),
    );
    installHtml(`<style>.lp-form-feedback { display: none; }</style>
      <form data-merlin-form="frm_1">
        <div class="lp-field">
          <input data-merlin-field="email" name="email" value="a@b.co">
        </div>
        <div data-merlin-success hidden class="lp-form-feedback">Obrigado! O arquivo começará a ser baixado em breve.</div>
        <button type="submit">Enviar</button>
      </form>`);
    window.location.href = 'http://localhost/';
    submitForm();
    const success = document.querySelector('[data-merlin-success]') as HTMLElement;
    await vi.waitFor(() => expect(success.style.display).toBe('block'));

    expect(success.textContent).toBe('Obrigado! O arquivo começará a ser baixado em breve.');
    expect((document.querySelector('.lp-field') as HTMLElement).hidden).toBe(true);
    expect(window.location.href).not.toBe('https://example.com/obrigado');

    await vi.advanceTimersByTimeAsync(FORM_REDIRECT_COUNTDOWN_SECONDS * 1000);
    expect(window.location.href).toBe('https://example.com/obrigado');
  });

  it('fills sample values and sends the preview header', async () => {
    const fetchMock = vi.fn(async () => ({ok: true, json: async () => ({success: true})}));
    vi.stubGlobal('fetch', fetchMock);
    install('preview-token');
    const email = document.querySelector('[name="email"]') as HTMLInputElement;
    expect(email.value).toBe('teste+preview@exemplo.com');
    submitForm();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const init = call[1];
    const headers = new Headers(init.headers);
    expect(headers.get('X-Merlin-Preview')).toBe('preview-token');
    expect(JSON.parse(String(init.body)).email).toBe('teste+preview@exemplo.com');
    expect(JSON.parse(String(init.body)).data.nome).toBe('Teste');
    expect(JSON.parse(String(init.body)).data.aceite).toBe(true);
  });

  it('leaves ignored fields out of the payload', async () => {
    const fetchMock = vi.fn(async () => ({ok: true, json: async () => ({success: true})}));
    vi.stubGlobal('fetch', fetchMock);
    installHtml(`<form data-merlin-form="frm_1">
      <input data-merlin-field="email" name="email" value="a@b.co">
      <input name="nome" value="Ana">
      <input name="extra" value="nao" data-merlin-ignore="">
      <button type="submit">Enviar</button>
    </form>`);
    submitForm();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(call[1].body)).data).toEqual({nome: 'Ana'});
  });

  it('keeps a nested success message visible', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ok: true, json: async () => ({success: true})})),
    );
    installHtml(`<form data-merlin-form="frm_1">
      <div>
        <input data-merlin-field="email" name="email" value="a@b.co">
        <input name="nome" value="Ana">
        <p data-merlin-success hidden>ok</p>
        <button type="submit">Enviar</button>
      </div>
    </form>`);
    submitForm();
    const success = document.querySelector('[data-merlin-success]') as HTMLElement;
    await vi.waitFor(() => expect(success.hidden).toBe(false));
    expect(success.textContent).toBe('ok');
    expect((document.querySelector('form > div') as HTMLElement).hidden).toBe(false);
    expect((document.querySelector('[name="nome"]') as HTMLElement).hidden).toBe(true);
  });

  it('adds an off-screen honeypot and sends it empty', async () => {
    const fetchMock = vi.fn(async () => ({ok: true, json: async () => ({success: true})}));
    vi.stubGlobal('fetch', fetchMock);
    install();
    const hp = document.querySelector('[name="hp"]') as HTMLInputElement;
    expect(hp).not.toBeNull();
    expect(hp.type).not.toBe('hidden');
    expect(hp.style.left).toBe('-9999px');
    expect(hp.tabIndex).toBe(-1);
    submitForm();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(call[1].body)).hp).toBe('');
  });
});
