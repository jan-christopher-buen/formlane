CREATE TRIGGER "AdminActivity_no_truncate" BEFORE TRUNCATE ON "AdminActivity" FOR EACH STATEMENT EXECUTE FUNCTION formlane_prevent_activity_change();
