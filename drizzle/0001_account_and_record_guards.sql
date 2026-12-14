CREATE FUNCTION gym_touch_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER touch_users BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION gym_touch_record();
--> statement-breakpoint
CREATE TRIGGER touch_memberships BEFORE UPDATE ON memberships
  FOR EACH ROW EXECUTE FUNCTION gym_touch_record();
--> statement-breakpoint
CREATE TRIGGER touch_classes BEFORE UPDATE ON gym_classes
  FOR EACH ROW EXECUTE FUNCTION gym_touch_record();
--> statement-breakpoint
CREATE TRIGGER touch_bookings BEFORE UPDATE ON bookings
  FOR EACH ROW EXECUTE FUNCTION gym_touch_record();
--> statement-breakpoint
-- Invalidate existing logins even if an account is reactivated before the next request.
CREATE FUNCTION gym_revoke_logins() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.role, NEW.is_active, NEW.password_hash, NEW.email)
     IS DISTINCT FROM (OLD.role, OLD.is_active, OLD.password_hash, OLD.email) THEN
    NEW.auth_version := OLD.auth_version + 1;
  ELSIF NEW.auth_version < OLD.auth_version THEN
    RAISE EXCEPTION 'Invalid account version' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER revoke_logins BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION gym_revoke_logins();
--> statement-breakpoint
-- Check new assignments, keeping historical relationships intact after role changes.
CREATE FUNCTION gym_check_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target uuid;
BEGIN
  target := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
  PERFORM 1 FROM public.users
    WHERE id = target AND role = TG_ARGV[1]::public.user_role AND is_active FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid account assignment' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER membership_member BEFORE INSERT OR UPDATE OF member_id ON memberships
  FOR EACH ROW EXECUTE FUNCTION gym_check_assignment('member_id', 'MEMBER');
--> statement-breakpoint
CREATE TRIGGER class_trainer BEFORE INSERT OR UPDATE OF trainer_id ON gym_classes
  FOR EACH ROW EXECUTE FUNCTION gym_check_assignment('trainer_id', 'TRAINER');
--> statement-breakpoint
CREATE TRIGGER booking_member BEFORE INSERT OR UPDATE OF member_id ON bookings
  FOR EACH ROW EXECUTE FUNCTION gym_check_assignment('member_id', 'MEMBER');
