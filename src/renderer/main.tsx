import '@fontsource/newsreader/400.css';
import '@fontsource/newsreader/500.css';
import '@fontsource/great-vibes/400.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';

// No StrictMode: it would run App's mount effect twice in development and call whenReady() twice.
createRoot(document.getElementById('root')!).render(<App />);
