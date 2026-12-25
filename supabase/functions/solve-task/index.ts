
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    });

  try {
    // 1. Проверяем авторизацию
    const authHeader = req.headers.get("Authorization");

    if (!authHeader?.startsWith("Bearer ")) {
      return json({ error: "Требуется авторизация" }, 401);
    }

    // 2. Подключаем Supabase
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseKey = Deno.env.get("SUPABASE_ANON_KEY");

    if (!supabaseUrl || !supabaseKey) {
      console.error("Не настроены переменные Supabase");

      return json({
        error: "Ошибка конфигурации Supabase",
      }, 500);
    }

    const supabase = createClient(
      supabaseUrl,
      supabaseKey,
      {
        global: {
          headers: {
            Authorization: authHeader,
          },
        },
      }
    );

    // 3. Проверяем пользователя
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      console.error(
        "Ошибка авторизации:",
        authError?.message
      );

      return json({
        error: "Не удалось подтвердить пользователя",
      }, 401);
    }

    // 4. Получаем задание
    const body = await req.json();
    const prompt = body?.prompt;

    if (
      typeof prompt !== "string" ||
      !prompt.trim()
    ) {
      return json({
        error: "Добавь текст задания",
      }, 400);
    }

    if (prompt.length > 12000) {
      return json({
        error: "Задание слишком длинное",
      }, 400);
    }

    // 5. Настройки Groq
    const apiKey = Deno.env.get("AI_API_KEY");

    if (!apiKey) {
      return json({
        error: "Не настроен AI_API_KEY",
      }, 500);
    }

    // Правильный адрес API
    const base = (
      Deno.env.get("AI_BASE_URL") ||
      "https://api.groq.com/openai/v1"
    ).replace(/\/+$/, "");

    const model =
      Deno.env.get("AI_MODEL") ||
      "openai/gpt-oss-120b";

    // Проверяем URL
    try {
      const parsedUrl = new URL(base);

      if (
        parsedUrl.protocol !== "https:" ||
        parsedUrl.hostname !== "api.groq.com"
      ) {
        return json({
          error: "Проверь значение AI_BASE_URL",
        }, 500);
      }
    } catch {
      return json({
        error: "Некорректный AI_BASE_URL",
      }, 500);
    }

    // 6. Отправляем задание в Groq
    const response = await fetch(
      `${base}/chat/completions`,
      {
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
                "Ты GDZMaster — универсальный школьный помощник. Помогай по математике, физике, химии, русскому языку, литературе, истории, географии, биологии, английскому и другим школьным предметам. Решай задания понятно и правильно. Показывай основные шаги решения, объясняй формулы и правила, затем указывай итоговый ответ. Если условие неполное или номер упражнения не позволяет определить учебник, попроси автора учебника или фотографию задания. Не выдумывай условия упражнений и источники.",
            },
            {
              role: "user",
              content: prompt.trim(),
            },
          ],
          temperature: 0.3,
        }),
      }
    );

    // 7. Обрабатываем ответ Groq
    const result = await response.json();

    if (!response.ok) {
      const providerError =
        result?.error?.message ||
        "Ошибка ИИ-провайдера";

      console.error(
        "Ошибка Groq:",
        providerError
      );

      return json({
        error: providerError,
      }, 502);
    }

    const answer =
      result?.choices?.[0]?.message?.content;

    if (typeof answer !== "string") {
      console.error(
        "Groq не вернул текстовый ответ"
      );

      return json({
        error: "ИИ не вернул ответ",
      }, 502);
    }

    // 8. Сохраняем решение
    const { error: saveError } = await supabase
      .from("solutions")
      .insert({
        user_id: user.id,
        prompt: prompt.trim(),
        answer,
      });

    if (saveError) {
      console.error(
        "Ошибка сохранения:",
        saveError.message
      );
    }

    // 9. Возвращаем ответ
    return json({ answer });

  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : String(error);

    console.error(
      "Ошибка solve-task:",
      message
    );

    return json({
      error: message,
    }, 500);
  }
});
