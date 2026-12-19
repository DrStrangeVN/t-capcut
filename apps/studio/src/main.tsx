import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles/liquid-glass.css';

const HeadlessRenderer = lazy(() => import('./HeadlessRenderer'));
const isHeadlessRender =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('headlessRender') === '1';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isHeadlessRender ? (
      <Suspense fallback={null}>
        <HeadlessRenderer />
      </Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>
);
