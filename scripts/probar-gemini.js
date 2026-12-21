/**
 * scripts/probar-gemini.js
 * Prueba MANUAL del proveedor Gemini: una llamada mínima con texto ficticio (sin datos personales) para verificar
 * conexión, clave, modelo y salida JSON. Solo corre con IA_PROVEEDOR=gemini. No imprime la clave ni el texto.
 * Lee las variables del entorno (o de .env si se carga con: node --env-file=.env scripts/probar-gemini.js).
 * Uso: node --env-file=.env scripts/probar-gemini.js
 */
if (process.env.IA_PROVEEDOR !== 'gemini') {
  console.log('Omitido: IA_PROVEEDOR no es «gemini».');
  process.exit(0);
}
const clave = (process.env.GEMINI_API_KEY || '').trim();
if (!clave) {
  console.error('Falta GEMINI_API_KEY.');
  process.exit(2);
}
const modelo = (process.env.GEMINI_MODELO || '').trim() || 'gemini-flash-latest';
const timeout = Number(process.env.GEMINI_TIMEOUT_MS) > 0 ? Number(process.env.GEMINI_TIMEOUT_MS) : 60000;

(async () => {
  const control = new AbortController();
  const t = setTimeout(() => control.abort(), timeout);
  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': clave },
        signal: control.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: 'Responde solo con JSON que cumpla el esquema.' }] },
          contents: [{ role: 'user', parts: [{ text: 'Texto ficticio: la persona A presentó un memorial el 1 de marzo.' }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 512,
            responseMimeType: 'application/json',
            responseJsonSchema: {
              type: 'object',
              additionalProperties: false,
              required: ['tipo', 'resumen'],
              properties: { tipo: { type: 'string', enum: ['memorial', 'otro'] }, resumen: { type: 'string', maxLength: 200 } },
            },
          },
        }),
      },
    );
    if (!r.ok) {
      console.error(`FALLO: HTTP ${r.status} (${{ 400: 'petición inválida', 401: 'clave inválida', 403: 'clave sin permiso', 404: 'modelo no encontrado', 429: 'límite del proveedor' }[r.status] || 'error del servicio'})`);
      process.exit(1);
    }
    const datos = await r.json();
    const texto = (datos.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
    let json;
    try { json = JSON.parse(texto); } catch { json = null; }
    const valido = json && ['memorial', 'otro'].includes(json.tipo) && typeof json.resumen === 'string';
    const uso = datos.usageMetadata || {};
    console.log(`Modelo: ${datos.modelVersion || modelo}`);
    console.log(`Tokens: entrada ${uso.promptTokenCount ?? '?'}, salida ${uso.candidatesTokenCount ?? '?'}`);
    console.log(valido ? 'OK: conexión, modelo y JSON correctos.' : 'FALLO: la respuesta no es el JSON esperado.');
    process.exit(valido ? 0 : 1);
  } catch (e) {
    console.error(`FALLO: ${e && e.name === 'AbortError' ? 'tiempo agotado' : 'sin conexión'}`);
    process.exit(1);
  } finally {
    clearTimeout(t);
  }
})();
