import { Button, ErrorMessage } from '@affine/component';
import { useLocalMcp } from '@affine/core/desktop/local-mcp/connection';
import { WorkspaceService } from '@affine/core/modules/workspace';
import { useI18n } from '@affine/i18n';
import { useLiveData, useService } from '@toeverything/infra';
import { useState } from 'react';

import { IntegrationSettingHeader, IntegrationSettingToggle } from '../setting';
import MCPIcon from './MCP.inline.svg';
import * as styles from './setting-panel.css';

function quote(value: string) {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

export function LocalMcpPanel() {
  const t = useI18n();
  const { connection, scope } = useLocalMcp();
  const state = useLiveData(connection.state$);
  const workspace = useLiveData(useService(WorkspaceService).workspace.name$);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');

  function update(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setCopied('');
    action()
      .catch(() => setError(t['com.affine.integration.local-mcp.error']()))
      .finally(() => setBusy(false));
  }

  function copy(kind: 'command' | 'toml' | 'json' | 'additional') {
    if (!state) return;
    const { node, client } = state;
    const name =
      kind === 'additional'
        ? 'affine-local-' + client.split(/[\\/]/).at(-2)?.slice(0, 8)
        : 'affine-local';
    const command =
      state.codex +
      ' mcp add ' +
      name +
      ' -- ' +
      (client.includes('\\')
        ? 'node "' + client + '"'
        : quote(node) + ' ' + quote(client));
    const toml =
      '[mcp_servers.' +
      name +
      ']\ncommand = ' +
      JSON.stringify(node) +
      '\nargs = ' +
      JSON.stringify([client]);
    const json = JSON.stringify(
      { mcpServers: { [name]: { command: node, args: [client] } } },
      null,
      2
    );
    setError('');
    navigator.clipboard
      .writeText({ command, toml, json, additional: command }[kind])
      .then(() => setCopied(kind))
      .catch(() => setError(t['com.affine.integration.local-mcp.copyError']()));
  }

  return (
    <div className={styles.stack} data-testid="local-mcp-panel">
      <IntegrationSettingHeader
        icon={<img src={MCPIcon} />}
        name={t['com.affine.integration.local-mcp.name']()}
        desc={workspace ?? ''}
        action={
          <span className={styles.tag}>
            {state
              ? Object.values(state.grants).some(Boolean)
                ? t['com.affine.integration.local-mcp.editing']()
                : t['com.affine.integration.local-mcp.enabled']()
              : t['com.affine.integration.local-mcp.off']()}
          </span>
        }
      />
      <IntegrationSettingToggle
        name={t['com.affine.integration.local-mcp.read']()}
        desc={t['com.affine.integration.local-mcp.details']()}
        checked={!!state}
        onChange={checked =>
          update(async () => {
            if (checked) await connection.start(scope);
            else await connection.stop(true);
          })
        }
      />
      {state && (
        <>
          <IntegrationSettingToggle
            name={t['com.affine.integration.local-mcp.write']()}
            desc={t['com.affine.integration.local-mcp.limits']()}
            checked={state.grants.create}
            onChange={checked =>
              update(() => connection.setPermission('create', checked))
            }
          />
          <IntegrationSettingToggle
            name={t['com.affine.integration.local-mcp.edit']()}
            desc={t['com.affine.integration.local-mcp.editDesc']()}
            checked={state.grants.edit}
            onChange={checked =>
              update(() => connection.setPermission('edit', checked))
            }
          />
          <IntegrationSettingToggle
            name={t['com.affine.integration.local-mcp.delete']()}
            desc={t['com.affine.integration.local-mcp.deleteDesc']()}
            checked={state.grants.delete}
            onChange={checked =>
              update(() => connection.setPermission('delete', checked))
            }
          />
          <section className={styles.panel}>
            <div className={styles.panelHeader}>
              <div className={styles.title}>
                {t['com.affine.integration.local-mcp.connect']()}
              </div>
            </div>
            <div className={styles.skeletons}>
              <div className={styles.description}>
                {t['com.affine.integration.local-mcp.steps']()}
              </div>
              <div className={styles.rowActions}>
                <Button
                  variant="primary"
                  data-testid="local-mcp-command"
                  onClick={() => copy('command')}
                >
                  {copied === 'command'
                    ? t['com.affine.integration.local-mcp.copied']()
                    : t['com.affine.integration.local-mcp.command']()}
                </Button>
                <Button
                  onClick={() => copy('additional')}
                  data-testid="local-mcp-additional"
                >
                  {copied === 'additional'
                    ? t['com.affine.integration.local-mcp.copied']()
                    : t['com.affine.integration.local-mcp.additional']()}
                </Button>
                <Button onClick={() => copy('toml')}>
                  {copied === 'toml'
                    ? t['com.affine.integration.local-mcp.copied']()
                    : t['com.affine.integration.local-mcp.toml']()}
                </Button>
              </div>
            </div>
            <div className={styles.row}>
              <div className={styles.title}>
                {t['com.affine.integration.local-mcp.client']()}
              </div>
              <Button onClick={() => copy('json')}>
                {copied === 'json'
                  ? t['com.affine.integration.local-mcp.copied']()
                  : t['com.affine.integration.local-mcp.json']()}
              </Button>
            </div>
          </section>
        </>
      )}
      {error && <ErrorMessage>{error}</ErrorMessage>}
    </div>
  );
}
