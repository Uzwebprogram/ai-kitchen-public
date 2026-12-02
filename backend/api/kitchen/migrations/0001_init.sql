-- Kitchen owns the "kitchen" schema: catalog, recipes and per-account favourites.
-- Localised text is jsonb {"uz": ..., "ru": ..., "en": ...}; "uz" is required.
CREATE SCHEMA IF NOT EXISTS kitchen;

CREATE TABLE kitchen.category (
  id uuid PRIMARY KEY,
  slug text UNIQUE NOT NULL,
  name jsonb NOT NULL CHECK (name ? 'uz'),
  image text NOT NULL,
  position integer NOT NULL
);

CREATE TABLE kitchen.product (
  id uuid PRIMARY KEY,
  slug text UNIQUE NOT NULL,
  icon text NOT NULL,
  name jsonb NOT NULL CHECK (name ? 'uz'),
  pantry_staple boolean NOT NULL DEFAULT false  -- salt, oil, spices: ignored when matching
);

CREATE TABLE kitchen.recipe (
  id uuid PRIMARY KEY,
  slug text UNIQUE NOT NULL,
  category_id uuid NOT NULL REFERENCES kitchen.category,
  cuisine text NOT NULL CHECK (cuisine IN ('uz', 'int')),
  minutes integer NOT NULL CHECK (minutes > 0),
  level text NOT NULL CHECK (level IN ('easy', 'medium', 'hard')),
  kcal integer CHECK (kcal >= 0),
  servings integer NOT NULL CHECK (servings > 0),
  image text NOT NULL,
  allergens text[] NOT NULL DEFAULT '{}',
  name jsonb NOT NULL CHECK (name ? 'uz'),
  published boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recipe_published_category ON kitchen.recipe (published, category_id);

CREATE TABLE kitchen.recipe_ingredient (
  recipe_id uuid NOT NULL REFERENCES kitchen.recipe ON DELETE CASCADE,
  position integer NOT NULL,
  product_id uuid REFERENCES kitchen.product,
  name jsonb NOT NULL CHECK (name ? 'uz'),
  quantity numeric CHECK (quantity > 0),
  unit text NOT NULL,
  PRIMARY KEY (recipe_id, position)
);
CREATE INDEX recipe_ingredient_product ON kitchen.recipe_ingredient (product_id);

CREATE TABLE kitchen.recipe_step (
  recipe_id uuid NOT NULL REFERENCES kitchen.recipe ON DELETE CASCADE,
  position integer NOT NULL,
  title jsonb NOT NULL CHECK (title ? 'uz'),
  body jsonb NOT NULL CHECK (body ? 'uz'),
  timer_seconds integer CHECK (timer_seconds > 0),
  PRIMARY KEY (recipe_id, position)
);

CREATE TABLE kitchen.favorite (
  account_id uuid NOT NULL,
  recipe_id uuid NOT NULL REFERENCES kitchen.recipe ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, recipe_id)
);

-- Staff actions on content (who published or hid what, when).
CREATE TABLE kitchen.audit_log (
  id uuid PRIMARY KEY,
  actor_id uuid NOT NULL,
  action text NOT NULL,
  object_type text NOT NULL,
  object_id uuid NOT NULL,
  details jsonb NOT NULL DEFAULT '{}',
  request_id text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_object ON kitchen.audit_log (object_type, object_id, at);
