/** Settings → Files and links. */
import { FolderCog, ChevronRight } from 'lucide-react';
import { DefaultFileToOpen, NewFileLocation, AttachmentLocation, NewLinkFormat, DeleteAttachmentsWithFile, TrashOption } from '../../../stores/settingsStore';
import { Toggle, Dropdown, TextInput } from '../SettingControls';
import { ConfigFolderOverrideInput, ICON, RebuildVaultCacheButton, type SettingItemDef, type SettingTabBuildContext, type SettingTabDef } from './shared';

export function buildFilesTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, settings, setSetting, set } = c;
  /* ---------------- Files and links ---------------- */
  const files: SettingTabDef = {
    id: 'file',
    name: t('tab.files'),
    icon: <FolderCog size={ICON} />,
    section: 'options',
    groups: [
      // Tarjeta 1 — Opciones Generales de Archivos (Sin Encabezado Superior, 1:1 con Urano)
      {
        id: 'files-general',
        items: [
          // Fila 1 — Archivo predeterminado al abrir
          {
            id: 'default-file-to-open',
            name: t('files.defaultFileToOpen'),
            desc: t('files.defaultFileToOpenDesc'),
            control: (
              <Dropdown<DefaultFileToOpen>
                value={settings.defaultFileToOpen}
                ariaLabel={t('files.defaultFileToOpen')}
                options={[
                  { value: 'last-opened', label: t('files.defaultFileToOpenOptions.lastOpened') },
                  { value: 'daily-note', label: t('files.defaultFileToOpenOptions.dailyNote') },
                  { value: 'none', label: t('files.defaultFileToOpenOptions.none') },
                ]}
                onChange={set('defaultFileToOpen')}
              />
            ),
          },
          // Fila 2 — Siempre fijar el foco en las pestañas nuevas
          {
            id: 'always-focus-new-tabs',
            name: t('files.alwaysFocusNewTabs'),
            desc: t('files.alwaysFocusNewTabsDesc'),
            control: (
              <Toggle
                value={settings.alwaysFocusNewTabs}
                onChange={set('alwaysFocusNewTabs')}
                ariaLabel={t('files.alwaysFocusNewTabs')}
              />
            ),
          },
          // Fila 3 — Ubicación por defecto para nuevas notas
          {
            id: 'new-file-location',
            name: t('files.newFileLocation'),
            desc: t('files.newFileLocationDesc'),
            control: (
              <Dropdown<NewFileLocation>
                value={settings.newFileLocation}
                ariaLabel={t('files.newFileLocation')}
                options={[
                  { value: 'root', label: t('files.newFileLocationOptions.root') },
                  { value: 'current', label: t('files.newFileLocationOptions.current') },
                  { value: 'folder', label: t('files.newFileLocationOptions.folder') },
                ]}
                onChange={set('newFileLocation')}
              />
            ),
          },
          ...(settings.newFileLocation === 'folder'
            ? [
                {
                  id: 'new-file-folder-path',
                  name: t('files.newFileFolderPath'),
                  desc: t('files.newFileFolderPathDesc'),
                  control: (
                    <TextInput
                      value={settings.newFileFolderPath}
                      placeholder={t('files.folderPlaceholder')}
                      onChange={set('newFileFolderPath')}
                      ariaLabel={t('files.newFileFolderPath')}
                    />
                  ),
                } as SettingItemDef,
              ]
            : []),
          // Fila 4 — Ubicación predeterminada para los archivos adjuntos nuevos
          {
            id: 'attachment-location',
            name: t('files.attachmentLocation'),
            desc: t('files.attachmentLocationDesc'),
            aliases: ['image', 'imagen', 'paste', 'pegar', 'adjunto'],
            control: (
              <Dropdown<AttachmentLocation>
                value={settings.attachmentLocation}
                ariaLabel={t('files.attachmentLocation')}
                options={[
                  { value: 'root', label: t('files.attachmentLocationOptions.root') },
                  { value: 'folder', label: t('files.attachmentLocationOptions.folder') },
                  { value: 'current', label: t('files.attachmentLocationOptions.current') },
                  { value: 'subfolder', label: t('files.attachmentLocationOptions.subfolder') },
                ]}
                onChange={set('attachmentLocation')}
              />
            ),
          },
          ...(settings.attachmentLocation === 'folder'
            ? [
                {
                  id: 'attachment-folder',
                  name: t('files.attachmentFolderPath'),
                  desc: t('files.attachmentFolderPathDesc'),
                  control: (
                    <TextInput
                      value={settings.attachmentFolderPath}
                      placeholder={t('files.attachmentDefaultPlaceholder')}
                      onChange={set('attachmentFolderPath')}
                      ariaLabel={t('files.attachmentFolderPath')}
                    />
                  ),
                } as SettingItemDef,
              ]
            : []),
          ...(settings.attachmentLocation === 'subfolder'
            ? [
                {
                  id: 'attachment-subfolder',
                  name: t('files.attachmentSubfolderPath'),
                  desc: t('files.attachmentSubfolderPathDesc'),
                  control: (
                    <TextInput
                      value={settings.attachmentSubfolderPath}
                      placeholder={t('files.attachmentDefaultPlaceholder')}
                      onChange={set('attachmentSubfolderPath')}
                      ariaLabel={t('files.attachmentSubfolderPath')}
                    />
                  ),
                } as SettingItemDef,
              ]
            : []),
        ],
      },

      // Sección "Enlaces" (Tarjeta 2 con Encabezado Enlaces, 1:1 con Urano)
      {
        id: 'files-links',
        heading: t('files.linksHeading'),
        items: [
          // Fila 1 — Nuevo formato de enlace
          {
            id: 'new-link-format',
            name: t('files.newLinkFormat'),
            desc: t('files.newLinkFormatDesc'),
            control: (
              <Dropdown<NewLinkFormat>
                value={settings.newLinkFormat}
                ariaLabel={t('files.newLinkFormat')}
                options={[
                  { value: 'shortest', label: t('files.newLinkFormatOptions.shortest') },
                  { value: 'relative', label: t('files.newLinkFormatOptions.relative') },
                  { value: 'absolute', label: t('files.newLinkFormatOptions.absolute') },
                ]}
                onChange={set('newLinkFormat')}
              />
            ),
          },
          // Fila 2 — Actualizar los enlaces internos automáticamente
          {
            id: 'always-update-links',
            name: t('files.alwaysUpdateLinks'),
            desc: t('files.alwaysUpdateLinksDesc'),
            aliases: ['rename', 'renombrar', 'wikilink'],
            control: (
              <Toggle
                value={settings.alwaysUpdateLinks}
                onChange={set('alwaysUpdateLinks')}
                ariaLabel={t('files.alwaysUpdateLinks')}
              />
            ),
          },
          // Fila 3 — Usar [[Wikilinks]]
          {
            id: 'use-wikilinks',
            name: t('files.useWikilinks'),
            desc: t('files.useWikilinksDesc'),
            aliases: ['wikilink', 'markdown', 'enlace'],
            control: (
              <Toggle
                value={settings.useWikilinks}
                onChange={set('useWikilinks')}
                ariaLabel={t('files.useWikilinks')}
              />
            ),
          },
          // Fila 4 — Mostrar todos los tipos de archivo
          {
            id: 'detect-all-file-extensions',
            name: t('files.detectAllFileExtensions'),
            desc: t('files.detectAllFileExtensionsDesc'),
            aliases: ['extension', 'extensiones', 'all', 'todos', 'unsupported', 'archivos'],
            control: (
              <Toggle
                value={settings.detectAllFileExtensions}
                onChange={set('detectAllFileExtensions')}
                ariaLabel={t('files.detectAllFileExtensions')}
              />
            ),
          },
        ],
      },

      // Tarjeta 3 — Sección Papelera (Tarjeta con Encabezado Papelera, 1:1 con Urano)
      {
        id: 'files-trash',
        heading: t('files.trashHeading'),
        items: [
          // Fila 1 — Confirmar antes de eliminar archivos
          {
            id: 'confirm-file-deletion',
            name: t('files.confirmFileDeletion'),
            desc: t('files.confirmFileDeletionDesc'),
            aliases: ['confirm', 'delete', 'eliminar', 'confirmar'],
            control: (
              <Toggle
                value={settings.confirmFileDeletion}
                onChange={set('confirmFileDeletion')}
                ariaLabel={t('files.confirmFileDeletion')}
              />
            ),
          },
          // Fila 2 — Eliminar adjuntos al eliminar archivos
          {
            id: 'delete-attachments-with-file',
            name: t('files.deleteAttachmentsWithFile'),
            desc: t('files.deleteAttachmentsWithFileDesc'),
            aliases: ['attachments', 'adjuntos', 'delete', 'eliminar', 'unlinked'],
            control: (
              <Dropdown<DeleteAttachmentsWithFile>
                value={settings.deleteAttachmentsWithFile}
                ariaLabel={t('files.deleteAttachmentsWithFile')}
                options={[
                  { value: 'ask', label: t('files.deleteAttachmentsOptions.ask') },
                  { value: 'always', label: t('files.deleteAttachmentsOptions.always') },
                  { value: 'never', label: t('files.deleteAttachmentsOptions.never') },
                ]}
                onChange={set('deleteAttachmentsWithFile')}
              />
            ),
          },
          // Fila 3 — Archivos eliminados
          {
            id: 'trash-option',
            name: t('files.trashOption'),
            desc: t('files.trashOptionDesc'),
            aliases: ['trash', 'papelera', 'reciclaje', 'delete', 'recycle'],
            control: (
              <Dropdown<TrashOption>
                value={settings.trashOption}
                ariaLabel={t('files.trashOption')}
                options={[
                  { value: 'system', label: t('files.trashOptionOptions.system') },
                  { value: 'local', label: t('files.trashOptionOptions.local') },
                  { value: 'none', label: t('files.trashOptionOptions.none') },
                ]}
                onChange={set('trashOption')}
              />
            ),
          },
        ],
      },

      // Tarjeta 4 — Sección Avanzado (Tarjeta con Encabezado Avanzado, 1:1 con Urano)
      {
        id: 'files-advanced',
        heading: t('files.advancedHeading'),
        items: [
          // Fila 1 — Archivos excluidos
          {
            id: 'excluded-files',
            name: t('files.excludedFiles'),
            desc: t('files.excludedFilesDesc'),
            aliases: ['ignore', 'exclude', 'excluir', 'filtros', 'filters'],
            className: 'mod-clickable',
            onClick: () => {
              window.dispatchEvent(new CustomEvent('urano:open-excluded-files'));
            },
            control: (
              <div
                className="clickable-icon flex items-center justify-center p-1 text-urano-muted hover:text-urano-text transition-colors cursor-pointer"
                aria-label={t('files.excludedFiles')}
                onClick={(e) => {
                  e.stopPropagation();
                  window.dispatchEvent(new CustomEvent('urano:open-excluded-files'));
                }}
              >
                <ChevronRight size={18} />
              </div>
            ),
          },
          // Fila 2 — Anular la carpeta de configuración
          {
            id: 'override-config-folder',
            name: t('files.configFolderOverride'),
            desc: (
              <>
                <span>{t('files.configFolderOverrideDesc')}</span>
                <br />
                <span>{t('files.configFolderOverrideMustStartWithDot')}</span>
              </>
            ),
            aliases: ['config', 'configuration', 'configuración', 'override', 'carpeta'],
            control: (
              <ConfigFolderOverrideInput
                value={settings.configFolderOverride || ''}
                placeholder={t('files.configFolderPlaceholder')}
                ariaLabel={t('files.configFolderOverride')}
                onCommit={(next) => setSetting('configFolderOverride', next)}
              />
            ),
          },
          // Fila 3 — Permitir URI callbacks
          {
            id: 'uri-callbacks',
            name: t('files.uriCallbacks'),
            desc: (
              <>
                <span>{t('files.uriCallbacksDesc')}&nbsp;</span>
                <a
                  className="setting-link"
                  href="https://github.com/FranciscoArias10/Urano#uri-callbacks"
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => {
                    e.stopPropagation();
                  }}
                >
                  {t('files.learnMore')}
                </a>
              </>
            ),
            aliases: ['uri', 'callback', 'x-callback-url', 'protocolo'],
            control: (
              <Toggle
                value={settings.allowUriCallbacks}
                onChange={set('allowUriCallbacks')}
                ariaLabel={t('files.uriCallbacks')}
              />
            ),
          },
          // Fila 4 — Reconstruir caché de la bóveda
          {
            id: 'reindex-vault',
            name: t('files.reindexVault'),
            desc: (
              <>
                <span className="mod-warning">
                  {t('files.reindexVaultDesc')}
                </span>
                <br />
                <a
                  className="setting-link"
                  href="https://github.com/FranciscoArias10/Urano#almacenamiento-de-datos"
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => {
                    e.stopPropagation();
                  }}
                >
                  {t('files.learnMore')}
                </a>
              </>
            ),
            aliases: ['reindex', 'reconstruir', 'cache', 'caché', 'metadata', 'index'],
            control: <RebuildVaultCacheButton t={t} />,
          },
        ],
      },
    ],
  };
  return files;
}
