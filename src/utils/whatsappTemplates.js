/** Only expose campaign-relevant template data, never account credentials. */
export function summarizeWhatsAppTemplate(template) {
  const body = template.components?.find((component) => component.type === 'BODY')?.text || '';
  const footer = template.components?.find((component) => component.type === 'FOOTER')?.text || '';
  const bodyVariables = [...new Set([...body.matchAll(/\{\{\s*([\w]+)\s*\}\}/g)].map((match) => match[1]))];
  return {
    name: template.name,
    language: template.language,
    category: template.category,
    status: template.status,
    body,
    ...(footer && { footer }),
    bodyVariables,
    manualSupported: !(template.components || []).some(component => ['HEADER', 'BUTTONS', 'CAROUSEL'].includes(component.type)),
  };
}
