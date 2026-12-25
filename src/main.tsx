import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App } from './app/app'
import { createAppServices } from './app/create-app-services'
import './i18n'
import './styles.css'

const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
async function start() {
  const configuration = await createAppServices()
  createRoot(document.getElementById('root')!).render(
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <App {...configuration} />
      </BrowserRouter>
    </QueryClientProvider>,
  )
}
void start()
