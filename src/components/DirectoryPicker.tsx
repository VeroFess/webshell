import { useEffect, useState } from 'react';

import type { DirectoryListing } from '../../shared/protocol';
import { useI18n } from '../lib/i18n';
import { jsonRequest } from '../lib/network';

interface DirectoryPickerProps {
  value: string;
  onChange(nextValue: string): void;
}

function buildBrowseUrl(targetPath?: string): string {
  if (!targetPath?.trim()) {
    return '/api/fs/directories';
  }

  return `/api/fs/directories?path=${encodeURIComponent(targetPath.trim())}`;
}

export function DirectoryPicker({ value, onChange }: DirectoryPickerProps) {
  const { t, localizeError } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [listing, setListing] = useState<DirectoryListing | null>(null);
  const [manualPath, setManualPath] = useState('');

  async function browse(targetPath?: string): Promise<void> {
    setIsLoading(true);
    setError('');

    try {
      const response = await jsonRequest<DirectoryListing>(buildBrowseUrl(targetPath));
      setListing(response);
      setManualPath(response.currentPath);
    } catch (browseError) {
      setError(
        localizeError(
          browseError instanceof Error ? browseError.message : t('errorFailedToLoadDirectories')
        )
      );
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    void browse(value);
  }, [isOpen, value]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  function selectCurrentPath(): void {
    if (!listing) {
      return;
    }

    onChange(listing.currentPath === listing.workspaceRoot ? '' : listing.currentPath);
    setIsOpen(false);
  }

  return (
    <div className="directory-picker">
      <div className="directory-picker__field">
        <button
          type="button"
          className="directory-picker__trigger"
          onClick={() => setIsOpen(true)}
        >
          <span>{t('workingDirectory')}</span>
          <strong>{value || t('serverWorkspaceRoot')}</strong>
        </button>
        {value ? (
          <button type="button" className="ghost-button" onClick={() => onChange('')}>
            {t('useWorkspaceRoot')}
          </button>
        ) : null}
      </div>

      {isOpen ? (
        <div className="directory-dialog__backdrop" onClick={() => setIsOpen(false)}>
          <section className="directory-dialog" onClick={(event) => event.stopPropagation()}>
            <div className="directory-dialog__header">
              <div>
                <p className="section-kicker">{t('serverDirectoryPicker')}</p>
                <h3>{t('chooseWorkingDirectoryOnBackendHost')}</h3>
              </div>
              <div className="directory-dialog__header-actions">
                <button type="button" className="ghost-button" onClick={() => setIsOpen(false)}>
                  {t('close')}
                </button>
                <button
                  type="button"
                  className="primary-button"
                  onClick={selectCurrentPath}
                  disabled={!listing}
                >
                  {t('useCurrentFolder')}
                </button>
              </div>
            </div>

            <div className="directory-dialog__controls">
              <label>
                {t('serverPath')}
                <input
                  value={manualPath}
                  onChange={(event) => setManualPath(event.target.value)}
                  placeholder={t('serverPathPlaceholder')}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void browse(manualPath);
                    }
                  }}
                />
              </label>
              <div className="directory-dialog__toolbar">
                <button type="button" className="ghost-button" onClick={() => void browse()}>
                  {t('workspaceRootAction')}
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => void browse(listing?.parentPath)}
                  disabled={!listing?.parentPath}
                >
                  {t('upOneLevel')}
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => void browse(manualPath)}
                  disabled={!manualPath.trim()}
                >
                  {t('go')}
                </button>
              </div>
            </div>

            {error ? <p className="form-error">{error}</p> : null}

            {listing ? (
              <>
                <div className="directory-dialog__breadcrumbs">
                  {listing.breadcrumbs.map((entry) => (
                    <button
                      key={entry.path}
                      type="button"
                      className="directory-chip"
                      onClick={() => void browse(entry.path)}
                    >
                      {entry.name}
                    </button>
                  ))}
                </div>

                <div className="directory-dialog__body">
                  <div className="directory-dialog__pane">
                    <div className="section-head">
                      <h4>{t('roots')}</h4>
                      <span>{listing.roots.length}</span>
                    </div>
                    <div className="directory-dialog__list">
                      {listing.roots.map((entry) => (
                        <button
                          key={entry.path}
                          type="button"
                          className={`directory-row ${
                            listing.currentPath === entry.path ? 'directory-row--active' : ''
                          }`}
                          onClick={() => void browse(entry.path)}
                        >
                          <strong>{entry.name}</strong>
                          <span>{entry.path}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="directory-dialog__pane">
                    <div className="section-head">
                      <h4>{t('folders')}</h4>
                      <span>{listing.directories.length}</span>
                    </div>
                    <div className="directory-dialog__list">
                      {listing.directories.length ? (
                        listing.directories.map((entry) => (
                          <button
                            key={entry.path}
                            type="button"
                            className="directory-row"
                            onClick={() => void browse(entry.path)}
                          >
                            <strong>{entry.name}</strong>
                            <span>{entry.path}</span>
                          </button>
                        ))
                      ) : (
                        <div className="directory-row directory-row--empty">
                          <strong>{t('noSubdirectories')}</strong>
                          <span>{t('folderIsEmpty')}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="directory-dialog__loading">
                <span>
                  {isLoading ? t('loadingDirectories') : t('openServerDirectoryBrowser')}
                </span>
              </div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
