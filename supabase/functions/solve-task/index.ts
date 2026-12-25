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
    const supabaseKey = Deno.env.get("SUPABASE_ANON_KEY");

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
    ).replace(/\/$/, "");

    const model =
      Deno.env.get("AI_MODEL") || "openai/gpt-oss-120b";

    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content:
              "Ты GDZMaster — учебный помощник по всем школьным предметам. Отвечай на русском языке, объясняй решение понятными шагами. Если пользователь указывает предмет, класс, номер упражнения или учебник (например: «математика, 6 класс, номер 4.300»), сначала используй встроенный поиск в интернете, чтобы найти точное условие. Сверяй автора, название учебника, класс, издание и номер. Не угадывай условие и не выдавай решение от другого учебника за нужное. Если нашлось несколько вариантов или не удалось надёжно определить учебник, попроси автора/издательство либо фото страницы. Если условие найдено, кратко перескажи его своими словами, затем реши пошагово и укажи источники с URL, если они доступны. Не копируй большие фрагменты учебников или готовых решебников. Если задание уже полностью дано пользователем, решай его напрямую; поиск используй, когда он действительно нужен.",
          },
          {
            role: "user",
            content: prompt.trim(),
          },
        ],
        tools: [{ type: "browser_search" }],
        temperature: 0.3,
      }),
    });

    const result = await response.json();

    if (!response.ok) {
      console.error("AI provider error:", response.status, result);
      return json(
        { error: result.error?.message || "Ошибка ИИ-провайдера" },
        502
      );
    }

    const answer = result.choices?.[0]?.message?.content;

    if (typeof answer !== "string") {
      console.error("AI response did not contain text", result);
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

    return json({ answer });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Function error:", message);
    return json({ error: message }, 500);
  }
});
