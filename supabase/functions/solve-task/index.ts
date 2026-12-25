import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return json({ error: "Требуется авторизация" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseKey =
      Deno.env.get("SUPABASE_ANON_KEY") ||
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY");

    if (!supabaseUrl || !supabaseKey) {
      console.error("Не настроены переменные Supabase");
      return json({ error: "Ошибка конфигурации Supabase" }, 500);
    }

    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      console.error("Ошибка авторизации:", authError?.message);
      return json({ error: "Не удалось подтвердить пользователя" }, 401);
    }

    const body = await req.json();
    const prompt = body?.prompt;

    if (typeof prompt !== "string" || !prompt.trim()) {
      return json({ error: "Добавь текст задания" }, 400);
    }
    if (prompt.length > 12000) {
      return json({ error: "Задание слишком длинное" }, 400);
    }

    const apiKey = Deno.env.get("AI_API_KEY");
    if (!apiKey) {
      return json({ error: "Не настроен AI_API_KEY" }, 500);
    }

    const base = (Deno.env.get("AI_BASE_URL") || "https://api.groq.com/openai/v1").replace(/\/+$/, "");
    const model = Deno.env.get("AI_MODEL") || "openai/gpt-oss-120b";

    try {
      const parsedUrl = new URL(base);
      if (parsedUrl.protocol !== "https:" || parsedUrl.hostname !== "api.groq.com") {
        return json({ error: "Проверь значение AI_BASE_URL" }, 500);
      }
    } catch {
      return json({ error: "Некорректный AI_BASE_URL" }, 500);
    }

    // Включаем поиск для запросов по школьным учебникам и номерам упражнений.
    const wantsWebSearch =
      /(?:\b\d{1,2}\s*(?:класс|кл\.?)\b|№\s*[\d.]+|номер(?:\s+упражнения)?\s*[\d.]+|упражнен\w*|учебник\w*|автор\s+учебник\w*|задач\w*\s*№?\s*[\d.]+)/i.test(prompt);

    const messages = [
      {
        role: "system",
        content:
          "Ты GDZMaster — школьный помощник. Если пользователь указывает предмет, класс и номер упражнения из учебника, сначала попробуй найти это упражнение в интернете с помощью browser_search. Не проси пользователя присылать условие до попытки поиска. Сверяй предмет, класс, автора, название учебника, издание и номер. Если нашёл несколько разных упражнений с таким номером или не можешь надёжно определить нужное, объясни неоднозначность и попроси только автора учебника или фото страницы. Не выдумывай условие и не выдавай решение от другого учебника. Если условие найдено и проверено, реши его пошагово, понятным школьнику языком, и укажи итоговый ответ. При использовании поиска добавляй ссылки на источники, если они доступны. Для обычных задач, условие которых пользователь написал полностью, решай сразу без требования искать учебник.",
      },
      { role: "user", content: prompt.trim() },
    ];

    const requestBody: Record<string, unknown> = {
      model,
      messages,
      temperature: 0.3,
      max_completion_tokens: 3000,
      citation_options: "enabled",
    };

    if (wantsWebSearch) {
      if (!["openai/gpt-oss-120b", "openai/gpt-oss-20b"].includes(model)) {
        return json({
          error: "Для поиска в интернете выбери AI_MODEL=openai/gpt-oss-120b или openai/gpt-oss-20b",
        }, 500);
      }
      requestBody.tools = [{ type: "browser_search" }];
      requestBody.tool_choice = "required";
    }

    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    });

    const result = await response.json();

    if (!response.ok) {
      const providerError = result?.error?.message || "Ошибка ИИ-провайдера";
      console.error("Ошибка Groq:", providerError);
      return json({ error: providerError }, 502);
    }

    const answer = result?.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) {
      console.error("Groq не вернул текстовый ответ:", JSON.stringify(result).slice(0, 3000));
      return json({ error: "ИИ не вернул текстовый ответ" }, 502);
    }

    const { error: saveError } = await supabase.from("solutions").insert({
      user_id: user.id,
      prompt: prompt.trim(),
      answer,
    });

    if (saveError) {
      console.error("Ошибка сохранения:", saveError.message);
    }

    return json({ answer, searchUsed: wantsWebSearch });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Ошибка solve-task:", message);
    return json({ error: message }, 500);
  }
});
