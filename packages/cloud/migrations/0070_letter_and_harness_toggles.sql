-- Писать ли сопроводительное письмо в автоотклике. true - как раньше: модель
-- пишет письмо и ответы на вопросы формы. false - письмо не пишется; форма без
-- вопросов отправляется сразу, форма с вопросами по-прежнему их получает, а
-- форма, где hh требует письмо, уходит человеку.
alter table apply_filter
  add column if not exists write_letter boolean not null default true;

-- Отключённые оператором интеграции с харнесами. Список id (`claude`,
-- `opencode`, ...). Отключённый харнес не предлагается в выборе писателя, но
-- его каталог продолжает обновляться: включение не ждёт нового опроса.
alter table user_settings
  add column if not exists disabled_harnesses text[] not null default '{}';
