import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './gd/App';
import './gd/styles.css';

const path = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';

if (path === '/celeste' || path.startsWith('/celeste/')) {
  window.location.replace('https://neutralberry.com/');
} else if (path === '/admin') {
  window.location.replace(`/gd/admin${window.location.search}${window.location.hash}`);
} else if (path === '/gd') {
  window.location.replace(`/${window.location.search}${window.location.hash}`);
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode><App /></StrictMode>,
  );
}
