-- migrate:up

-- D-096: more control over the online menu's look (SPEC §12.7). The owner may
-- set the page background and text colour (null = the template's own) and pick
-- a load animation. The page keeps text readable whatever colours are picked
-- (menu-ui palette.ts), so any #rrggbb is accepted here.
alter table menu_profiles
  add column background_color text check (background_color ~ '^#[0-9a-f]{6}$'),
  add column text_color text check (text_color ~ '^#[0-9a-f]{6}$'),
  add column load_animation text not null default 'none'
    check (load_animation in ('none', 'fade', 'rise', 'cascade'));

-- migrate:down

alter table menu_profiles
  drop column load_animation,
  drop column text_color,
  drop column background_color;
