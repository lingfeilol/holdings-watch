update settings
set llm_model = 'deepseek-flash',
    llm_base_url = 'https://api.deepseek.com/v1',
    updated_at = now()
where llm_model in (
  'gpt-4o-mini',
  'deepseek-chat',
  'deepseek-reasoner',
  'deepseek-v4-flash',
  'deepseek-v4-flash-vision-exp'
);
