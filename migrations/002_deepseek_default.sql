update settings
set llm_model = 'deepseek-chat',
    llm_base_url = 'https://api.deepseek.com/v1',
    updated_at = now()
where llm_model = 'gpt-4o-mini';
