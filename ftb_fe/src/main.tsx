// First: installs the production copy protection before React loads.
import './lib/protect.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import { DataProvider } from './context/DataContext.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import { WatchProvider } from './context/WatchContext.tsx';
import { ToastProvider } from './components/Toast.tsx';
import { MaintenanceProvider } from './context/MaintenanceContext.tsx';
import './index.css';
import { registerServiceWorker, reportCrashes } from './lib/pwa.ts';

reportCrashes();
registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <MaintenanceProvider>
          <AuthProvider>
            <WatchProvider>
              <DataProvider>
                <App />
              </DataProvider>
            </WatchProvider>
          </AuthProvider>
        </MaintenanceProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
