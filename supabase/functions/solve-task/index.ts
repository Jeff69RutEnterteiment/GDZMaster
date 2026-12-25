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
      Deno.env.get("SUPABASE_ANON_KEY") ??
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY");

    if (!supabaseUrl || !supabaseKey) {
      console.error("Supabase environment variables are missing");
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
      console.error("Auth error:", authError?.message);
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

    const base = (
      Deno.env.get("AI_BASE_URL") ||
      "https://api.groq.com/openai/v1"
    ).replace(/\/+$/, "");

    const model = Deno.env.get("AI_MODEL") || "openai/gpt-oss-120b";

    let parsedBase: URL;
    try {
      parsedBase = new URL(base);
    } catch {
      return json({ error: "Некорректный AI_BASE_URL" }, 500);
    }

    if (parsedBase.protocol !== "https:") {
      return json({ error: "AI_BASE_URL должен использовать HTTPS" }, 500);
    }

    // Включаем веб-поиск только для запросов об учебниках и номерах упражнений.
    const wantsWebSearch =
      /(?:\b\d{1,2}\s*класс\b|№\s*[\d.]+|номер(?:\s+упражнения)?\s*[\d.]+|упражнен\w*|учебник\w*|автор\s+учебник\w*)/i
        .test(prompt);

    const systemPrompt =
      "Ты GDZMaster — универсальный школьный помощник по всем предметам. " +
      "Сначала определи предмет и тему задания по запросу. Отвечай на русском языке, " +
      "объясняй решение понятными шагами и указывай итоговый ответ. " +
      "Если пользователь указал предмет, класс и номер упражнения, используй веб-поиск, " +
      "чтобы найти точное условие. Сверяй предмет, класс, автора, название учебника, " +
      "издание и номер. Не угадывай условие и не выдавай задание из другого учебника " +
      "за нужное. Если нашлось несколько вариантов или источник не подтверждает условие, " +
      "попроси автора/издательство либо фото страницы. Если условие найдено, перескажи " +
      "его своими словами и реши пошагово. Указывай названия и URL использованных " +
      "источников, если они доступны. Не копируй большие фрагменты учебников или решебников. " +
      "Если пользователь уже прислал полное условие, решай его напрямую.";

    const requestBody: Record<string, unknown> = {
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: prompt.trim() },
      ],
      temperature: 0.3,
      max_completion_tokens: 3000,
      citation_options: "enabled",
    };

    if (wantsWebSearch) {
      if (model !== "openai/gpt-oss-120b" && model !== "openai/gpt-oss-20b") {
        return json({
          error: "Для интернет-поиска выбери AI_MODEL=openai/gpt-oss-120b в Supabase Secrets.",
        }, 400);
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
      const providerError =
        result?.error?.message || "Ошибка ИИ-провайдера";
      console.error("AI provider error:", response.status, providerError);
      return json({ error: providerError }, 502);
    }

    const answer = result?.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) {
      console.error("AI response did not contain text");
      return json({ error: "ИИ не вернул ответ" }, 502);
    }

    const { error: saveError } = await supabase
      .from("solutions")
      .insert({
        user_id: user.id,
        prompt: prompt.trim(),
        answer,
      });

    if (saveError) {
      console.error("Save error:", saveError.message);
    }

    return json({
      answer,
      searchUsed: wantsWebSearch,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Function error:", message);
    return json({ error: message }, 500);
  }
});
