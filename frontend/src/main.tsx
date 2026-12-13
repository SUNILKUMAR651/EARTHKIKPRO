import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';

// Ignore benign browser AbortError rejections (e.g. cancelled in-flight requests on navigation or iframe storage locks)
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason as { name?: string; message?: string } | string | null | undefined;
    const isAbort =
      (typeof reason === 'object' &&
        reason !== null &&
        (reason.name === 'AbortError' ||
          (typeof reason.message === 'string' && reason.message.toLowerCase().includes('aborterror')))) ||
      (typeof reason === 'string' && reason.toLowerCase().includes('aborterror'));
    if (isAbort) {
      event.preventDefault();
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
