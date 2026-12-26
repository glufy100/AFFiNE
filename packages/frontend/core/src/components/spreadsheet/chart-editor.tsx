import { Button, Modal, Tabs, uniReactRoot } from '@affine/component';
import { I18n } from '@affine/i18n';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { setChartOptions } from './chart-filters-form';
import { renderChart } from './chart-image';
import { type ChartSnapshot, chartTypes } from './chart-model';

type EditorOptions = {
  heading: string;
  libraryOnly?: boolean;
  editing: boolean;
  disabled?: boolean;
  focusFilters?: () => void;
  submit: () => void | Promise<void>;
};

type EditorProps = EditorOptions & {
  title: HTMLInputElement;
  data: HTMLElement;
  style: HTMLElement;
  status: HTMLElement;
  library: HTMLElement;
  plot: HTMLElement;
  preview: () => void;
  close: () => void;
  trigger: Element | null;
};

function attach(element: HTMLElement) {
  return (node: HTMLElement | null) => {
    if (node && element.parentElement !== node) node.append(element);
  };
}

function ChartEditor({
  heading,
  libraryOnly,
  editing,
  disabled,
  focusFilters,
  submit,
  title,
  data,
  style,
  status,
  library,
  plot,
  preview,
  close,
  trigger,
}: EditorProps) {
  const [tab, setTab] = useState('data');
  const cancel = useRef<HTMLButtonElement>(null);

  // The range and table editors own their inputs. Moving the nodes once
  // keeps draft values and the caret intact when switching between tabs.
  function bindForm(form: HTMLFormElement | null) {
    if (!form) return;
    function revealInvalid(event: Event) {
      if (!(event.target instanceof HTMLElement)) return;
      const field = event.target;
      flushSync(() => setTab(style.contains(field) ? 'style' : 'data'));
      for (
        let parent = field.parentElement;
        parent && parent !== form;
        parent = parent.parentElement
      ) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
      }
    }
    function onInput() {
      status.textContent = '';
      preview();
    }
    form.addEventListener('invalid', revealInvalid, true);
    form.addEventListener('input', onInput);
    form.addEventListener('change', preview);
    form.addEventListener('click', preview);
    form.onsubmit = async event => {
      event.preventDefault();
      if (disabled || form.inert) return;
      try {
        await submit();
      } catch {
        status.textContent = I18n['com.affine.spreadsheet.chart.save-error']();
      }
    };
    return () => {
      form.removeEventListener('invalid', revealInvalid, true);
      form.removeEventListener('input', onInput);
      form.removeEventListener('change', preview);
      form.removeEventListener('click', preview);
      form.onsubmit = null;
    };
  }

  if (libraryOnly) {
    return (
      <Modal
        open
        title={heading}
        width="min(420px,calc(100dvw - 24px))"
        onOpenChange={open => {
          if (!open) close();
        }}
        closeButtonOptions={{
          'aria-label': I18n['com.affine.spreadsheet.chart.settings-close'](),
        }}
        contentOptions={{
          className:
            'spreadsheet-chart-dialog spreadsheet-chart-config spreadsheet-library-modal',
        }}
      >
        <div className="spreadsheet-chart-library" ref={attach(library)} />
        <div ref={attach(status)} />
      </Modal>
    );
  }
  return (
    <Modal
      open
      title={heading}
      width="min(870px, calc(100dvw - 24px))"
      height="min(715px, calc(100dvh - 32px))"
      headerClassName="spreadsheet-chart-header"
      closeButtonOptions={{
        'aria-label': I18n['com.affine.spreadsheet.chart.settings-close'](),
      }}
      onOpenChange={open => {
        if (!open) close();
      }}
      contentOptions={{
        className: 'spreadsheet-chart-dialog spreadsheet-chart-config',
        onPointerDownOutside: event => event.preventDefault(),
        onOpenAutoFocus: event => {
          event.preventDefault();
          if (disabled) cancel.current?.focus();
          else if (focusFilters) focusFilters();
          else title.focus();
        },
        onCloseAutoFocus: event => {
          event.preventDefault();
          // AFFiNE keeps the closing dialog mounted during its view transition.
          // Only a different dialog should take precedence over the trigger.
          const activeDialog = document.activeElement?.closest('[role=dialog]');
          if (activeDialog && activeDialog !== event.target) return;
          if (trigger instanceof HTMLElement && trigger.isConnected) {
            trigger.focus({ preventScroll: true });
          }
        },
      }}
    >
      <div className="spreadsheet-chart-editor-layout">
        <div className="spreadsheet-chart-draft">
          <h3>{I18n['com.affine.spreadsheet.chart.preview']()}</h3>
          <div ref={attach(plot)} />
        </div>
        <form ref={bindForm} className="spreadsheet-chart-form">
          <label className="spreadsheet-chart-title-field" ref={attach(title)}>
            <span>{I18n['com.affine.spreadsheet.chart.title']()}</span>
          </label>
          <Tabs.Root
            value={tab}
            onValueChange={setTab}
            className="spreadsheet-chart-tabs"
          >
            <Tabs.List
              aria-label={I18n['com.affine.spreadsheet.chart.settings-name']()}
            >
              <Tabs.Trigger value="data">
                {I18n['com.affine.spreadsheet.chart.data']()}
              </Tabs.Trigger>
              <Tabs.Trigger value="style">
                {I18n['com.affine.spreadsheet.chart.style']()}
              </Tabs.Trigger>
            </Tabs.List>
            <Tabs.Content
              forceMount
              hidden={tab !== 'data'}
              value="data"
              ref={attach(data)}
            />
            <Tabs.Content
              forceMount
              hidden={tab !== 'style'}
              value="style"
              ref={attach(style)}
            />
          </Tabs.Root>
          <div ref={attach(status)} />
          <div className="spreadsheet-chart-toolbar spreadsheet-chart-submit">
            <Button variant="primary" disabled={disabled}>
              {editing
                ? I18n['Save']()
                : I18n['com.affine.spreadsheet.insert']()}
            </Button>
            <Button
              ref={cancel}
              onClick={event => {
                event.preventDefault();
                close();
              }}
            >
              {disabled
                ? I18n['com.affine.spreadsheet.close']()
                : I18n['Cancel']()}
            </Button>
          </div>
        </form>
      </div>
      {library.childElementCount > 0 && (
        <div className="spreadsheet-chart-library" ref={attach(library)} />
      )}
    </Modal>
  );
}

const mountEditor = uniReactRoot.createUniComponent(ChartEditor);

export function createChartEditor(snapshot: () => ChartSnapshot) {
  const title = document.createElement('input');
  title.maxLength = 120;
  title.placeholder = I18n['com.affine.spreadsheet.chart.title-example']();
  const type = document.createElement('select');
  setChartOptions(type, Object.entries(chartTypes));
  const data = document.createElement('div');
  const style = document.createElement('div');
  data.className = style.className = 'spreadsheet-chart-settings-pane';
  const plot = document.createElement('div');
  const status = document.createElement('p');
  status.className = 'spreadsheet-chart-status';
  status.setAttribute('role', 'status');
  const library = document.createElement('div');
  library.className = 'spreadsheet-chart-toolbar';
  let mounted: ReturnType<typeof mountEditor> | undefined;
  let busy = false;
  let pending = false;
  function preview() {
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      if (mounted)
        plot.replaceChildren(renderChart(snapshot(), { background: 'theme' }));
    });
  }

  function field(text: string, input: HTMLInputElement | HTMLSelectElement) {
    const label = document.createElement('label');
    const caption = document.createElement('span');
    caption.textContent = text;
    label.append(caption, input);
    data.append(label);
    return { caption, label };
  }

  function close() {
    mounted?.unmount();
    mounted = undefined;
  }

  return {
    title,
    type,
    field,
    data,
    style,
    status,
    library,
    close,
    get open() {
      return Boolean(mounted);
    },
    get busy() {
      return busy;
    },
    set busy(value: boolean) {
      busy = value;
      if (title.form) title.form.inert = value;
      library.inert = value;
    },
    show(options: EditorOptions) {
      if (mounted) return;
      let trigger = document.activeElement;
      while (trigger?.shadowRoot?.activeElement)
        trigger = trigger.shadowRoot.activeElement;
      mounted = mountEditor(
        document.createElement('div'),
        {
          ...options,
          trigger,
          title,
          data,
          style,
          status,
          library,
          plot,
          preview,
          close: () => {
            if (!busy) close();
          },
        },
        () => {}
      );
      if (!options.libraryOnly) preview();
    },
  };
}
