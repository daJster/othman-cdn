import { BrowserRouter, Route, Routes } from 'react-router'
import { Toaster } from '@/components/ui/sonner'
import LandingPage from '@/pages/LandingPage'
import { tools } from '@/tools/registry'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route index element={<LandingPage />} />
        {tools.map((tool) => (
          <Route key={tool.id} path={tool.path} element={<tool.component />} />
        ))}
      </Routes>
      <Toaster position="bottom-right" />
    </BrowserRouter>
  )
}

export default App
