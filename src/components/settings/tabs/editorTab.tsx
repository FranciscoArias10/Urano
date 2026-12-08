/** Settings → Editor (CodeMirror 6) options. */
import { PenLine, RotateCcw } from 'lucide-react';
import { Toggle, Dropdown, Slider } from '../SettingControls';
import { ICON, type SettingTabBuildContext, type SettingTabDef } from './shared';

export function buildEditorTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, settings, setSetting, set } = c;
  /* ---------------- Editor (CodeMirror 6) ---------------- */
  const editor: SettingTabDef = {
    id: 'editor',
    name: t('tab.editor'),
    icon: <PenLine size={ICON} />,
    section: 'options',
    groups: [
      /* Tarjeta 1 — Opciones Predeterminadas de Vista y Modo (Sin Título de Sección) */
      {
        id: 'editor-views',
        items: [
          {
            id: 'default-view-mode',
            name: t('editor.defaultViewMode'),
            desc: t('editor.defaultViewModeDesc'),
            control: (
              <Dropdown<'source' | 'preview'>
                value={settings.defaultViewMode}
                ariaLabel={t('editor.defaultViewMode')}
                options={[
                  { value: 'source', label: t('editor.defaultViewModeEditing') },
                  { value: 'preview', label: t('editor.defaultViewModeReading') },
                ]}
                onChange={set('defaultViewMode')}
              />
            ),
          },
          {
            id: 'default-editing-mode',
            name: t('editor.defaultEditingMode'),
            desc: t('editor.defaultEditingModeDesc'),
            aliases: ['live-preview', 'source'],
            control: (
              <Dropdown
                value={settings.livePreview ? 'live-preview' : 'source'}
                ariaLabel={t('editor.defaultEditingMode')}
                options={[
                  { value: 'live-preview', label: t('editor.defaultEditingModeLivePreview') },
                  { value: 'source', label: t('editor.defaultEditingModeSource') },
                ]}
                onChange={(v) => setSetting('livePreview', v === 'live-preview')}
              />
            ),
          },
          {
            id: 'editor-status',
            name: t('editor.editorStatus'),
            desc: t('editor.editorStatusDesc'),
            control: (
              <Toggle
                value={settings.showEditorStatus}
                onChange={set('showEditorStatus')}
                ariaLabel={t('editor.editorStatus')}
              />
            ),
          },
        ],
      },
      /* Tarjeta 2 — Pantalla */
      {
        id: 'editor-display',
        heading: t('editor.display'),
        items: [
          {
            id: 'show-inline-title',
            name: t('editor.showInlineTitle'),
            desc: t('editor.showInlineTitleDesc'),
            control: (
              <Toggle
                value={settings.showInlineTitle}
                onChange={set('showInlineTitle')}
                ariaLabel={t('editor.showInlineTitle')}
              />
            ),
          },
          {
            id: 'readable-line-length',
            name: t('editor.readableLineLength'),
            desc: t('editor.readableLineLengthDesc'),
            control: (
              <Toggle
                value={settings.readableLineLength}
                onChange={set('readableLineLength')}
                ariaLabel={t('editor.readableLineLength')}
              />
            ),
          },
          {
            id: 'strict-line-breaks',
            name: t('editor.strictLineBreaks'),
            desc: t('editor.strictLineBreaksDesc'),
            control: (
              <Toggle
                value={settings.strictLineBreaks}
                onChange={set('strictLineBreaks')}
                ariaLabel={t('editor.strictLineBreaks')}
              />
            ),
          },
          {
            id: 'properties-in-document',
            name: t('editor.propertiesInDocument'),
            desc: t('editor.propertiesInDocumentDesc'),
            control: (
              <Dropdown<'visible' | 'hidden' | 'source'>
                value={settings.propertiesInDocument}
                ariaLabel={t('editor.propertiesInDocument')}
                options={[
                  { value: 'visible', label: t('editor.propertiesVisible') },
                  { value: 'hidden', label: t('editor.propertiesHidden') },
                  { value: 'source', label: t('editor.propertiesSource') },
                ]}
                onChange={set('propertiesInDocument')}
              />
            ),
          },
          {
            id: 'fold-heading',
            name: t('editor.foldHeading'),
            desc: t('editor.foldHeadingDesc'),
            aliases: ['encabezado', 'h1', 'h2', 'h3'],
            control: (
              <Toggle
                value={settings.foldHeading}
                onChange={set('foldHeading')}
                ariaLabel={t('editor.foldHeading')}
              />
            ),
          },
          {
            id: 'fold-indent',
            name: t('editor.foldIndent'),
            desc: t('editor.foldIndentDesc'),
            aliases: ['sangrado', 'listas'],
            control: (
              <Toggle
                value={settings.foldIndent}
                onChange={set('foldIndent')}
                ariaLabel={t('editor.foldIndent')}
              />
            ),
          },
          {
            id: 'show-line-numbers',
            name: t('editor.showLineNumbers'),
            desc: t('editor.showLineNumbersDesc'),
            aliases: ['gutter', 'números de línea', 'line numbers'],
            control: (
              <Toggle
                value={settings.showLineNumbers}
                onChange={set('showLineNumbers')}
                ariaLabel={t('editor.showLineNumbers')}
              />
            ),
          },
          {
            id: 'indent-guides',
            name: t('editor.indentGuides'),
            desc: t('editor.indentGuidesDesc'),
            aliases: ['guías', 'indentation guides', 'show-indentation-guides'],
            control: (
              <Toggle
                value={settings.showIndentationGuides}
                onChange={set('showIndentationGuides')}
                ariaLabel={t('editor.indentGuides')}
              />
            ),
          },
          {
            id: 'right-to-left',
            name: t('editor.rightToLeft'),
            desc: t('editor.rightToLeftDesc'),
            aliases: ['rtl', 'árabe', 'hebreo'],
            control: (
              <Toggle
                value={settings.rightToLeft}
                onChange={set('rightToLeft')}
                ariaLabel={t('editor.rightToLeft')}
              />
            ),
          },
        ],
      },
      /* Tarjeta 3 — Comportamiento */
      {
        id: 'editor-behavior',
        heading: t('editor.behavior'),
        items: [
          {
            id: 'spellcheck',
            name: t('editor.spellcheck'),
            desc: t('editor.spellcheckDesc'),
            aliases: ['ortografía', 'corrector'],
            control: (
              <Toggle
                value={settings.spellcheck}
                onChange={set('spellcheck')}
                ariaLabel={t('editor.spellcheck')}
              />
            ),
          },
          {
            id: 'auto-pair-brackets',
            name: t('editor.autoPairBrackets'),
            desc: t('editor.autoPairBracketsDesc'),
            aliases: ['corchetes', 'brackets', 'quotes'],
            control: (
              <Toggle
                value={settings.autoPairBrackets}
                onChange={set('autoPairBrackets')}
                ariaLabel={t('editor.autoPairBrackets')}
              />
            ),
          },
          {
            id: 'auto-pair-markdown',
            name: t('editor.autoPairMarkdown'),
            desc: t('editor.autoPairMarkdownDesc'),
            aliases: ['markdown', 'negrita', 'cursiva'],
            control: (
              <Toggle
                value={settings.autoPairMarkdown}
                onChange={set('autoPairMarkdown')}
                ariaLabel={t('editor.autoPairMarkdown')}
              />
            ),
          },
          {
            id: 'smart-indent-lists',
            name: t('editor.smartIndentLists'),
            desc: t('editor.smartIndentListsDesc'),
            aliases: ['sangrado inteligente', 'smart lists', 'smart-indent'],
            control: (
              <Toggle
                value={settings.smartIndentLists}
                onChange={set('smartIndentLists')}
                ariaLabel={t('editor.smartIndentLists')}
              />
            ),
          },
          {
            id: 'indent-using-tabs',
            name: t('editor.useTabs'),
            desc: t('editor.useTabsDesc', { tabSize: settings.tabSize }),
            aliases: ['tabulaciones', 'tabs', 'use-tabs', 'tab'],
            control: (
              <Toggle
                value={settings.indentUsingTabs}
                onChange={set('indentUsingTabs')}
                ariaLabel={t('editor.useTabs')}
              />
            ),
          },
          {
            id: 'tab-size',
            name: t('editor.tabSize'),
            desc: t('editor.tabSizeDesc'),
            aliases: ['tabulación', 'indent', 'tamaño'],
            control: (
              <div className="flex items-center gap-2">
                {settings.tabSize !== 4 && (
                  <button
                    type="button"
                    className="extra-setting-button clickable-icon flex items-center justify-center p-1 text-urano-muted hover:text-urano-text transition-colors"
                    aria-label={t('editor.restoreDefaultTabSize')}
                    title={t('editor.restoreDefaultTabSize')}
                    onClick={() => setSetting('tabSize', 4)}
                  >
                    <RotateCcw size={15} />
                  </button>
                )}
                <Slider
                  value={settings.tabSize}
                  min={2}
                  max={8}
                  step={1}
                  format={(v) => `${v}`}
                  onChange={(v) => setSetting('tabSize', v)}
                  ariaLabel={t('editor.tabSize')}
                />
              </div>
            ),
          },
          {
            id: 'auto-convert-html',
            name: t('editor.autoConvertHtml'),
            desc: t('editor.autoConvertHtmlDesc'),
            aliases: ['html', 'pegar', 'paste'],
            control: (
              <Toggle
                value={settings.autoConvertHtml}
                onChange={set('autoConvertHtml')}
                ariaLabel={t('editor.autoConvertHtml')}
              />
            ),
          },
          {
            id: 'vim-mode',
            name: t('editor.vimMode'),
            desc: t('editor.vimModeDesc'),
            aliases: ['vim', 'modal', 'keymap'],
            control: (
              <Toggle
                value={settings.vimMode}
                onChange={set('vimMode')}
                ariaLabel={t('editor.vimMode')}
              />
            ),
          },
        ],
      },
    ],
  };
  return editor;
}
