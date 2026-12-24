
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

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: authError } =
      await supabase.auth.getUser();

    if (authError || !user) {
      return json({ error: "Не удалось подтвердить пользователя" }, 401);
    }

    const { prompt } = await req.json();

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
              "Ты GDZMaster — учебный помощник. Решай школьные задания кратко, правильно и понятно. Показывай основные шаги решения и итоговый ответ. Если условие неполное, попроси уточнение.",
          },
          {
            role: "user",
            content: prompt.trim(),
          },
        ],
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
    console.error("Function error:", error);
    return json({ error: "Внутренняя ошибка функции" }, 500);
  }
});
