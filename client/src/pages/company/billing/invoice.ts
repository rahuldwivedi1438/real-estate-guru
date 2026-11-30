import { api } from '../../../lib/api';
/** Fetch the authenticated GST invoice HTML and open it in a new tab (print → PDF from there). */
export async function openInvoice(id: number) {
  const win = window.open('', '_blank');
  try {
    const res = await api<Response>(`/subscription/invoices/${id}`, { raw: true });
    const html = await res.text();
    if (win) { win.document.open(); win.document.write(html); win.document.close(); }
    else { const url = URL.createObjectURL(new Blob([html], { type: 'text/html' })); window.location.href = url; }
  } catch (e) { win?.close(); throw e; }
}
