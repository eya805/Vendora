import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

function App() {
  const [status, setStatus] = useState('جاري الاتصال…')
  useEffect(() => {
    let active = true
    async function check() {
      try {
        const response = await fetch('/health', { signal: AbortSignal.timeout(3000) })
        if (!response.ok || (await response.json()).status !== 'ok') throw Error()
        if (active) setStatus('متصل بالسيرفر')
      } catch {
        if (active) setStatus('تعذّر الاتصال بالسيرفر، هنحاول تاني')
      }
    }
    void check()
    const timer = setInterval(check, 5000)
    return () => { active = false; clearInterval(timer) }
  }, [])
  return (
    <main className="mx-auto max-w-xl px-6 py-20 text-slate-900">
      <p className="font-bold text-teal-700">المورّد · بيئة التطوير</p>
      <h1 className="mt-4 text-3xl font-bold">إدارة المخزون والمبيعات</h1>
      <p className="my-6 rounded-xl bg-teal-50 p-4 text-teal-900" role="status">{status}</p>
      <p>أول خطوة في التطوير هي إضافة صنف وعرض رصيده.</p>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
