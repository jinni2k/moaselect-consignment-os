import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminConsolePage } from './pages/AdminConsolePage';

const CatalogPreviewPage = lazy(() =>
  import('./pages/StorefrontPage').then((m) => ({ default: m.StorefrontPage })),
);

export function App() {
  return (
    <Routes>
      <Route path="/" element={<AdminConsolePage />} />
      <Route path="/admin/*" element={<AdminConsolePage />} />
      <Route
        path="/preview"
        element={
          <Suspense
            fallback={
              <div className="flex min-h-screen items-center justify-center bg-slate-100 text-sm font-semibold text-slate-600">
                내부 상세페이지 검수 뷰를 불러오는 중입니다...
              </div>
            }
          >
            <CatalogPreviewPage />
          </Suspense>
        }
      />
      <Route
        path="/product/:id"
        element={
          <Suspense
            fallback={
              <div className="flex min-h-screen items-center justify-center bg-slate-100 text-sm font-semibold text-slate-600">
                내부 상세페이지 검수 뷰를 불러오는 중입니다...
              </div>
            }
          >
            <CatalogPreviewPage />
          </Suspense>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
