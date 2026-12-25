import { createApp, createHashHistory } from '@evjs/client';

import { routeTree } from './App';
import './index.css';

const app = createApp({ routeTree, history: createHashHistory() });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof app.router;
  }
}

app.render('#root');
