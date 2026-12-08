import React, { useEffect, useRef } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLineGutter,
  highlightSpecialChars,
  drawSelection,
  dropCursor,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import { autocompletion, completionKeymap, CompletionContext } from '@codemirror/autocomplete';

interface CodeEditorProps {
  code: string;
  onChange: (value: string) => void;
}

// Custom autocomplete for GM_* and autobrow.* APIs
function autobrowCompletions(context: CompletionContext) {
  const word = context.matchBefore(/[\w.]*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;

  const suggestions = [
    { label: 'autobrow.waitFor', type: 'function', info: 'Wait for DOM selector to exist (selector, timeoutMs)' },
    { label: 'autobrow.click', type: 'function', info: 'Safely click element or selector with full event dispatch' },
    { label: 'autobrow.type', type: 'function', info: 'Type text into input with framework-safe event triggers' },
    { label: 'autobrow.sleep', type: 'function', info: 'Pause execution for N milliseconds' },
    { label: 'autobrow.download', type: 'function', info: 'Download a file via extension background worker' },
    { label: 'autobrow.smartFillCV', type: 'function', info: 'Autofill form inputs on page using saved CV profile' },
    { label: 'autobrow.getCVProfile', type: 'function', info: 'Retrieve structured CV profile data' },
    { label: 'autobrow.toast', type: 'function', info: 'Display a floating notification pill on current page' },

    { label: 'GM_setValue', type: 'function', info: 'Store persistent per-script value (name, value)' },
    { label: 'GM_getValue', type: 'function', info: 'Retrieve persistent value (name, defaultValue)' },
    { label: 'GM_deleteValue', type: 'function', info: 'Remove stored value' },
    { label: 'GM_listValues', type: 'function', info: 'List all stored keys for this script' },
    { label: 'GM_xmlhttpRequest', type: 'function', info: 'Cross-origin fetch bypassing CORS' },
    { label: 'GM_addStyle', type: 'function', info: 'Inject CSS stylesheet into page' },
    { label: 'GM_notification', type: 'function', info: 'Display browser notification' },
    { label: 'GM_download', type: 'function', info: 'Trigger download with custom filename' },
    { label: 'GM_setClipboard', type: 'function', info: 'Copy string to system clipboard' },
    { label: 'GM_openInTab', type: 'function', info: 'Open URL in new browser tab' },
    { label: 'GM_log', type: 'function', info: 'Log message to Autobrow console' },
  ];

  return {
    from: word.from,
    options: suggestions,
  };
}

const lightEditorTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      fontSize: '13px',
      backgroundColor: '#ffffff',
      color: '#0f172a',
    },
    '.cm-content': {
      caretColor: '#4f46e5',
      padding: '10px 0',
    },
    '.cm-scroller': { overflow: 'auto' },
    '.cm-gutters': {
      backgroundColor: '#f8fafc',
      borderRight: '1px solid #e2e8f0',
      color: '#64748b',
    },
    '.cm-activeLine': { backgroundColor: '#f1f5f9' },
    '.cm-activeLineGutter': { backgroundColor: '#e2e8f0', color: '#0f172a' },
  },
  { dark: false }
);

const darkEditorTheme = [
  oneDark,
  EditorView.theme(
    {
      '&': {
        height: '100%',
        fontSize: '13px',
        backgroundColor: '#0f172a',
        color: '#e2e8f0',
      },
      '.cm-content': {
        caretColor: '#818cf8',
        padding: '10px 0',
      },
      '.cm-scroller': { overflow: 'auto' },
      '.cm-gutters': {
        backgroundColor: '#0b0f19',
        borderRight: '1px solid #1e293b',
        color: '#94a3b8',
      },
      '.cm-activeLine': { backgroundColor: 'rgba(30, 41, 59, 0.55)' },
      '.cm-activeLineGutter': { backgroundColor: '#1e293b', color: '#f8fafc' },
    },
    { dark: true }
  ),
];

function isDocumentDark(): boolean {
  if (typeof document === 'undefined') return true;
  return (
    document.documentElement.classList.contains('dark') ||
    document.documentElement.getAttribute('data-theme') === 'dark'
  );
}

export const CodeEditor: React.FC<CodeEditorProps> = ({ code, onChange }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartmentRef = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!containerRef.current) return;

    const themeCompartment = themeCompartmentRef.current;

    const startState = EditorState.create({
      doc: code,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        javascript(),
        themeCompartment.of(isDocumentDark() ? darkEditorTheme : lightEditorTheme),
        autocompletion({ override: [autobrowCompletions] }),
        keymap.of([...defaultKeymap, ...historyKeymap, ...completionKeymap]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({
      state: startState,
      parent: containerRef.current,
    });

    viewRef.current = view;

    const observer = new MutationObserver(() => {
      if (viewRef.current) {
        viewRef.current.dispatch({
          effects: themeCompartment.reconfigure(
            isDocumentDark() ? darkEditorTheme : lightEditorTheme
          ),
        });
      }
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });

    return () => {
      observer.disconnect();
      view.destroy();
    };
  }, []);

  // Sync external code changes
  useEffect(() => {
    if (viewRef.current) {
      const currentDoc = viewRef.current.state.doc.toString();
      if (currentDoc !== code) {
        viewRef.current.dispatch({
          changes: { from: 0, to: currentDoc.length, insert: code },
        });
      }
    }
  }, [code]);

  return (
    <div
      ref={containerRef}
      className="w-full h-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs"
    />
  );
};
