-- Spec 006 (manage), part 006k, task K1 of plan 006: the `kitchen` role, step 1 of 2. The enum value alone: a new
-- enum value cannot be used in the transaction that adds it, so everything that names `kitchen` is in the next
-- migration (20270106000100_kitchen_role.sql).
alter type public.tenant_role add value 'kitchen';
