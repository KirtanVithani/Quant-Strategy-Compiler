import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/layout/Layout'
import { Spinner } from './components/ui'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Editor = lazy(() => import('./pages/Editor'))
const Playground = lazy(() => import('./pages/Playground'))
const Scenarios = lazy(() => import('./pages/Scenarios'))
const DataPage = lazy(() => import('./pages/DataPage'))
const Library = lazy(() => import('./pages/Library'))
const Learn = lazy(() => import('./pages/Learn'))
const Settings = lazy(() => import('./pages/Settings'))

export default function App() {
  return (
    <Layout>
      <Suspense
        fallback={
          <div className="grid h-64 place-items-center">
            <Spinner className="h-6 w-6" />
          </div>
        }
      >
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/editor" element={<Editor />} />
          <Route path="/playground" element={<Playground />} />
          <Route path="/scenarios" element={<Scenarios />} />
          <Route path="/data" element={<DataPage />} />
          <Route path="/library" element={<Library />} />
          <Route path="/learn" element={<Learn />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Layout>
  )
}
