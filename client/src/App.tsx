import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminConsolePage } from './pages/AdminConsolePage';
import { StorefrontPage } from './pages/StorefrontPage';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<StorefrontPage />} />
      <Route path="/product/:id" element={<StorefrontPage />} />
      <Route path="/admin/*" element={<AdminConsolePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
