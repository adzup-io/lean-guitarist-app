-- Undo for 010-f15-weekly-board.sql: switches the weekly board off in the database.
-- Run in the Supabase SQL editor only if the board has to be withdrawn. It removes the board
-- function, the name check and the write grants F15 added, so nobody can read the board or
-- change the board fields any more. It keeps every row: practice_log, milestones and the
-- player_settings rows and columns (on_board, nickname, board_first, board_initial, time_zone)
-- stay as they are, so running 008 again later brings the board back with players' choices kept.
-- Run the app's matching change (the board taken out of js/board.js or the file removed) with it:
-- with the function gone, the app already hides the board (it treats the missing function as
-- "not switched on").

drop function if exists public.practice_board();
drop trigger if exists player_settings_board_check on public.player_settings;
drop function if exists public.player_settings_board_check();
drop function if exists public.board_name_ok(text);

-- back to F14's grants: the app may write only user_id, show_points and weekly_goal_min
revoke insert (on_board, board_name_style, nickname, board_first, board_initial, time_zone)
  on public.player_settings from authenticated;
revoke update (on_board, board_name_style, nickname, board_first, board_initial, time_zone)
  on public.player_settings from authenticated;
