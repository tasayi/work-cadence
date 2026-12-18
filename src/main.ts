import './styles/tokens.css';
import './styles/layout.css';
import './styles/notebook.css';
import './styles/components.css';
import './styles/print.css';

import { PlannerStore } from './state/store';
import { mountApp } from './ui/app';

const root = document.getElementById('app');
if (root) {
  const store = new PlannerStore();
  mountApp(root, store);
  void store.init();
}
