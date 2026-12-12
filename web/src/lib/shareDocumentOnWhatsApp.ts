export async function shareDocumentOnWhatsApp(args: {
  pdfUrl: string;
  filename: string;
  message: string;
  phone?: string | null;
}) {
  const response = await fetch(args.pdfUrl);
  if (!response.ok) throw new Error('Unable to download the PDF');
  const blob = await response.blob();
  const file = new File([blob], args.filename, { type: 'application/pdf' });
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], text: args.message });
    return 'shared';
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = args.filename;
  link.click();
  URL.revokeObjectURL(link.href);
  const digits = (args.phone ?? '').replace(/\D/g, '');
  const url = `https://wa.me/${digits}?text=${encodeURIComponent(args.message)}`;
  window.open(url, '_blank', 'noopener,noreferrer');
  return 'downloaded';
}
