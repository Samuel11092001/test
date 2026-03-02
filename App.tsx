import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export async function analyzeHardwareHealth(pcName: string, reports: any[]) {
  const prompt = `
    Analise os seguintes dados de hardware de um PC alugado chamado "${pcName}".
    Os dados contêm uso de CPU, RAM, Disco e Temperatura ao longo do tempo.
    Identifique se há componentes em risco ou que precisam de troca em breve.
    Forneça uma recomendação clara e curta.

    Dados recentes:
    ${JSON.stringify(reports.slice(0, 10))}

    Responda em Português, formatado em Markdown.
  `;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.0-flash-exp",
      contents: prompt,
    });
    return response.text;
  } catch (error) {
    console.error("Gemini Analysis Error:", error);
    return "Não foi possível realizar a análise no momento.";
  }
}
