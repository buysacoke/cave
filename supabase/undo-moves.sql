-- Cave update, Dec 2026: an undone move disappears from History (nothing really changed), and a one-time
-- cleanup of the entries from the Dec 27 and 28 testing. Run once in the SQL Editor, after history-moves.sql.

-- Undo erases the move it reverses: only 'moved' entries, only your own, only from the last 15 minutes.
create or replace function public.cave_forget_moves(p_ids bigint[])
returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not cave_is_member() then
    raise exception 'CAVE_AUTH: Sign in to make changes.';
  end if;
  delete from events
  where id = any(p_ids) and kind = 'moved' and who = cave_member_name() and at > now() - interval '15 minutes';
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.cave_forget_moves(bigint[]) from public, anon;
grant execute on function public.cave_forget_moves(bigint[]) to authenticated;

-- One-time cleanup:
-- 30 to 43: test moves that were undone, so the bottles ended where they started.
-- 28 and 29: the edit screen saved with nothing changed.
delete from public.events where id between 28 and 43 and code in ('1001', '1002', '1003', '1004', '1005', '1011');
-- 25 to 27: real moves of No. 1003 to 1005 into the wine fridge, saved before moves had their own kind.
update public.events set kind = 'moved', detail = 'from no location to Wine fridge'
where id in (25, 26, 27) and kind = 'edited' and code in ('1003', '1004', '1005');
