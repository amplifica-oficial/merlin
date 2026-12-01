import {Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle} from '@merlin/ui';
import type {HtmlAttribute} from '@merlin/types';
import {useGetPuck} from '@puckeditor/core';
import {useState} from 'react';
import {toast} from 'sonner';

import {network} from '../../lib/network';
import {asAttributeList} from '../../lib/puck/html/markup';
import {detectHtmlForms} from '../../lib/puck/html/import/detect-forms';
import type {HtmlImportResult} from '../../lib/puck/html/import/html-to-puck';

import {HtmlFormReview, useHtmlFormDrafts, type ExistingHtmlForm} from './HtmlFormReview';

function readFormFields(value: unknown): Array<{key: string; required: boolean}> {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap(field => {
    if (!field || typeof field !== 'object') {
      return [];
    }
    const record = field as {key?: unknown; required?: unknown};
    if (typeof record.key !== 'string' || !record.key) {
      return [];
    }
    return [{key: record.key, required: record.required === true}];
  });
}

function attributeMarkup(attributes: HtmlAttribute[]): string {
  return attributes
    .filter(
      attribute =>
        attribute.name !== 'class' && attribute.name !== 'style' && attribute.name !== 'data-merlin-import-id',
    )
    .map(attribute => `${attribute.name}="${attribute.value.replace(/"/g, '&quot;')}"`)
    .join(' ');
}

function prepareFormBlock(props: Record<string, unknown>, headHtml: string): HtmlImportResult {
  const attributes = asAttributeList(props.attributes);
  const inner = typeof props.html === 'string' ? props.html : '';
  const document = new DOMParser().parseFromString(`<form ${attributeMarkup(attributes)}>${inner}</form>`, 'text/html');
  const detected = detectHtmlForms(document).slice(0, 1);
  const form = document.querySelector('form');
  const nextAttributes: HtmlAttribute[] = [];
  if (form) {
    for (const attribute of form.attributes) {
      if (attribute.name === 'class' || attribute.name === 'style') {
        continue;
      }
      nextAttributes.push({name: attribute.name, value: attribute.value});
    }
  }

  return {
    data: {
      root: {props: {headHtml}},
      content: [
        {
          type: 'HtmlRaw',
          props: {
            ...props,
            tag: 'form',
            html: form?.innerHTML ?? inner,
            attributes: nextAttributes,
          },
        },
      ],
    },
    settings: {},
    forms: detected,
    report: {blocks: 1, rawFallbacks: 1, scripts: 0},
  };
}

export function HtmlFormConnectField() {
  const getPuck = useGetPuck();
  const [open, setOpen] = useState(false);
  const [blockId, setBlockId] = useState<string | null>(null);
  const [session, setSession] = useState<HtmlImportResult | null>(null);
  const [existingForms, setExistingForms] = useState<ExistingHtmlForm[]>([]);
  const [saving, setSaving] = useState(false);
  const htmlForms = useHtmlFormDrafts(session, 'Formulário');
  const selected = getPuck().selectedItem;
  const tag = selected && typeof selected.props.tag === 'string' ? selected.props.tag : '';

  if (tag !== 'form') {
    return null;
  }

  const openDialog = () => {
    const api = getPuck();
    const current = api.selectedItem;
    const id = current && typeof current.props.id === 'string' ? current.props.id : '';
    if (!current || !id) {
      return;
    }
    setBlockId(id);
    const rootProps = api.appState.data.root.props as Record<string, unknown> | undefined;
    const headHtml = typeof rootProps?.headHtml === 'string' ? rootProps.headHtml : '';
    setSession(prepareFormBlock(current.props as Record<string, unknown>, headHtml));
    setOpen(true);
    void network
      .fetch<Array<{publicId: string; name: string; fields?: unknown}>>('GET', '/forms')
      .then(forms =>
        setExistingForms(
          forms.map(form => ({
            publicId: form.publicId,
            name: form.name,
            fields: readFormFields(form.fields),
          })),
        ),
      )
      .catch(() => setExistingForms([]));
  };

  const connect = async () => {
    if (!session || !blockId) {
      return;
    }
    try {
      setSaving(true);
      const bound = await htmlForms.bind();
      const api = getPuck();
      const current = api.getItemById(blockId);
      const selector = api.getSelectorForId(blockId);
      const next = bound?.data.content[0] as {props?: Record<string, unknown>} | undefined;
      if (!current || !selector || !next?.props) {
        throw new Error('Could not update this form block');
      }
      api.dispatch({
        type: 'replace',
        destinationIndex: selector.index,
        destinationZone: selector.zone,
        data: {...current, props: {...current.props, ...next.props}},
      });
      if (bound?.warning) {
        toast.message(bound.warning);
      }
      toast.success('Formulário ligado');
      setOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to connect the form');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={openDialog}>
        Conectar formulário do Merlin
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Conectar formulário do Merlin</DialogTitle>
          </DialogHeader>
          <HtmlFormReview
            detected={htmlForms.detected}
            drafts={htmlForms.drafts}
            onChange={htmlForms.setDrafts}
            progress={saving ? htmlForms.progress : null}
            existingForms={existingForms}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              disabled={saving || !htmlForms.drafts.some(draft => draft.mode !== 'skip')}
              onClick={() => void connect()}
            >
              Ligar formulário
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
