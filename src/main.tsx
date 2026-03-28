import React from 'react';
import ReactDOM from 'react-dom/client';

import '@xterm/xterm/css/xterm.css';

import { App } from './App';
import { I18nProvider } from './lib/i18n';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>
);
