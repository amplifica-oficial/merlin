import {defaultFormFeedbackHtml, extractFeedbackElement} from '@merlin/shared';
import type {HtmlAttribute, PuckData} from '@merlin/types';

import {asAttributeList} from '../markup';

import {HTML_FORM_ID_ATTR, HTML_FORM_IMPORT_ATTR} from './detect-forms';

const IMPORT_ATTR_IN_HTML = new RegExp(`\\s${HTML_FORM_IMPORT_ATTR}\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)`, 'gi');

interface HtmlBlock {
  type: string;
  props: Record<string, unknown>;
  [key: string]: unknown;
}

function isBlock(value: unknown): value is HtmlBlock {
  return Boolean(value && typeof value === 'object' && 'type' in value && 'props' in value);
}

function mapContent(value: unknown, visit: (block: HtmlBlock) => HtmlBlock): unknown {
  if (Array.isArray(value)) {
    return value.map(item => mapContent(item, visit));
  }
  if (!isBlock(value)) {
    return value;
  }
  const next = visit(value);
  const children = next.props.children;
  if (!Array.isArray(children)) {
    return next;
  }
  return {...next, props: {...next.props, children: children.map(child => mapContent(child, visit))}};
}

function transformData(data: PuckData, visit: (block: HtmlBlock) => HtmlBlock): PuckData {
  const clone = structuredClone(data);
  return {...clone, content: mapContent(clone.content, visit) as PuckData['content']};
}

export function feedbackHtmlFor(html: string, successMessage: string, generated?: string): string {
  const hasSuccess = html.includes('data-merlin-success');
  const hasError = html.includes('data-merlin-error');
  if (hasSuccess && hasError) {
    return '';
  }
  const source = generated ?? defaultFormFeedbackHtml(successMessage);
  if (!hasSuccess && !hasError) {
    return source;
  }
  if (!hasSuccess) {
    return extractFeedbackElement(source, 'data-merlin-success') ?? defaultFormFeedbackHtml(successMessage);
  }
  return (
    extractFeedbackElement(source, 'data-merlin-error') ??
    '<p data-merlin-error hidden style="margin-top:14px;color:inherit"></p>'
  );
}

export function withMerlinForm(
  props: Record<string, unknown>,
  publicId: string,
  successMessage: string,
  generatedFeedback?: string,
): Record<string, unknown> {
  const attributes: HtmlAttribute[] = asAttributeList(props.attributes).filter(
    attribute => attribute.name !== HTML_FORM_ID_ATTR && attribute.name !== HTML_FORM_IMPORT_ATTR,
  );
  attributes.push({name: HTML_FORM_ID_ATTR, value: publicId});
  const html = typeof props.html === 'string' ? props.html : '';
  const feedback = feedbackHtmlFor(html, successMessage, generatedFeedback);
  return {
    ...props,
    attributes,
    html: feedback ? `${html}${feedback}` : html,
  };
}

export function updateFormBlock(
  data: PuckData,
  importId: string,
  update: (props: Record<string, unknown>) => Record<string, unknown>,
): PuckData {
  return transformData(data, block => {
    if (block.type !== 'HtmlRaw') {
      return block;
    }
    const attributes = asAttributeList(block.props.attributes);
    const matches = attributes.some(
      attribute => attribute.name === HTML_FORM_IMPORT_ATTR && attribute.value === importId,
    );
    if (!matches) {
      return block;
    }
    return {...block, props: update(block.props)};
  });
}

export function hasFormBlock(data: PuckData, importId: string): boolean {
  let found = false;
  transformData(data, block => {
    if (block.type === 'HtmlRaw') {
      const attributes = asAttributeList(block.props.attributes);
      if (attributes.some(attribute => attribute.name === HTML_FORM_IMPORT_ATTR && attribute.value === importId)) {
        found = true;
      }
    }
    return block;
  });
  return found;
}

export function stripImportIds(data: PuckData): PuckData {
  return transformData(data, block => {
    const attributes = asAttributeList(block.props.attributes);
    const html = typeof block.props.html === 'string' ? block.props.html : '';
    const attrHas = attributes.some(attribute => attribute.name === HTML_FORM_IMPORT_ATTR);
    const htmlHas = html.includes(HTML_FORM_IMPORT_ATTR);
    if (!attrHas && !htmlHas) {
      return block;
    }
    return {
      ...block,
      props: {
        ...block.props,
        ...(attrHas ? {attributes: attributes.filter(attribute => attribute.name !== HTML_FORM_IMPORT_ATTR)} : {}),
        ...(htmlHas ? {html: html.replace(IMPORT_ATTR_IN_HTML, '')} : {}),
      },
    };
  });
}

export function puckDataHasMerlinForm(data: PuckData | {content?: unknown}): boolean {
  return JSON.stringify(data).includes(`"${HTML_FORM_ID_ATTR}"`);
}

export function readFormBlockHtml(data: PuckData, importId: string): string {
  let html = '';
  transformData(data, block => {
    const attributes = asAttributeList(block.props.attributes);
    if (attributes.some(attribute => attribute.name === HTML_FORM_IMPORT_ATTR && attribute.value === importId)) {
      html = typeof block.props.html === 'string' ? block.props.html : '';
    }
    return block;
  });
  return html;
}
