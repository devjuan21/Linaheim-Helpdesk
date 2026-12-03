-- =============================================================================
-- File: 08_account_security_tests.sql (DEV / STAGING ONLY)
-- =============================================================================

BEGIN;

DO $$
DECLARE
    v_instance_id UUID := '00000000-0000-0000-0000-000000000000';
    v_sa1_id UUID := gen_random_uuid();
    v_sa2_id UUID := gen_random_uuid();
    v_admin_id UUID := gen_random_uuid();
    v_tech1_id UUID := gen_random_uuid();
    v_tech2_id UUID := gen_random_uuid();
    v_user1_id UUID := gen_random_uuid();
    v_user2_id UUID := gen_random_uuid();
    v_prov_admin_id UUID := gen_random_uuid();
    v_prov_tech_id UUID := gen_random_uuid();

    v_role_sa INT;
    v_role_admin INT;
    v_role_tech INT;
    v_role_user INT;
    v_comp_id INT;
    v_dept_id INT;
    v_cat_id INT;
    v_subcat_id INT;

    v_ticket1_id UUID;
    v_ticket1_num VARCHAR(30);
    v_ticket2_id UUID;
    v_ticket2_num VARCHAR(30);
    v_res JSONB;
    v_count INT;
    v_caught BOOLEAN;
BEGIN
    SELECT id INTO v_role_sa FROM public.roles WHERE slug = 'super_admin';
    SELECT id INTO v_role_admin FROM public.roles WHERE slug = 'admin';
    SELECT id INTO v_role_tech FROM public.roles WHERE slug = 'it_support';
    SELECT id INTO v_role_user FROM public.roles WHERE slug = 'end_user';

    IF v_role_sa IS NULL OR v_role_admin IS NULL OR v_role_tech IS NULL OR v_role_user IS NULL THEN
        RAISE EXCEPTION 'Seed roles missing. Apply 01 through 07 before running 08_account_security_tests.sql.';
    END IF;

    SELECT id INTO v_comp_id FROM public.companies ORDER BY id LIMIT 1;
    SELECT id INTO v_dept_id FROM public.departments WHERE is_active = TRUE ORDER BY id LIMIT 1;
    SELECT s.category_id, s.id INTO v_cat_id, v_subcat_id
    FROM public.ticket_subcategories s
    WHERE s.is_active = TRUE
    ORDER BY s.id
    LIMIT 1;

    SELECT COALESCE(
        (SELECT instance_id FROM auth.users LIMIT 1),
        '00000000-0000-0000-0000-000000000000'::UUID
    ) INTO v_instance_id;

    INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, created_at, updated_at,
        confirmation_token, recovery_token, email_change_token_new, email_change
    )
    SELECT
        v_instance_id, u.uid, 'authenticated', 'authenticated', u.email,
        extensions.crypt('TempTestPass#2026!', extensions.gen_salt('bf')),
        NOW(), NOW(), NOW(), '', '', '', ''
    FROM (VALUES
        (v_sa1_id,        'test.sa1.'   || substr(v_sa1_id::text, 1, 8)   || '@example.invalid'),
        (v_sa2_id,        'test.sa2.'   || substr(v_sa2_id::text, 1, 8)   || '@example.invalid'),
        (v_admin_id,      'test.adm.'   || substr(v_admin_id::text, 1, 8) || '@example.invalid'),
        (v_tech1_id,      'test.tech1.' || substr(v_tech1_id::text, 1, 8) || '@example.invalid'),
        (v_tech2_id,      'test.tech2.' || substr(v_tech2_id::text, 1, 8) || '@example.invalid'),
        (v_user1_id,      'test.usr1.'  || substr(v_user1_id::text, 1, 8) || '@example.invalid'),
        (v_user2_id,      'test.usr2.'  || substr(v_user2_id::text, 1, 8) || '@example.invalid'),
        (v_prov_admin_id, 'test.padm.'  || substr(v_prov_admin_id::text, 1, 8) || '@example.invalid'),
        (v_prov_tech_id,  'test.ptch.'  || substr(v_prov_tech_id::text, 1, 8)  || '@example.invalid')
    ) AS u(uid, email);

    INSERT INTO public.profiles (id, email, first_name, last_name, role_id, company_id, department_id, is_active)
    VALUES
        (v_sa1_id,   'test.sa1.'   || substr(v_sa1_id::text, 1, 8)   || '@example.invalid', 'Test', 'SuperAdmin1', v_role_sa,    v_comp_id, v_dept_id, TRUE),
        (v_sa2_id,   'test.sa2.'   || substr(v_sa2_id::text, 1, 8)   || '@example.invalid', 'Test', 'SuperAdmin2', v_role_sa,    v_comp_id, v_dept_id, TRUE),
        (v_admin_id, 'test.adm.'   || substr(v_admin_id::text, 1, 8) || '@example.invalid', 'Test', 'Admin',       v_role_admin, v_comp_id, v_dept_id, TRUE),
        (v_tech1_id, 'test.tech1.' || substr(v_tech1_id::text, 1, 8) || '@example.invalid', 'Tech', 'Assigned',    v_role_tech,  v_comp_id, v_dept_id, TRUE),
        (v_tech2_id, 'test.tech2.' || substr(v_tech2_id::text, 1, 8) || '@example.invalid', 'Tech', 'Other',       v_role_tech,  v_comp_id, v_dept_id, TRUE),
        (v_user1_id, 'test.usr1.'  || substr(v_user1_id::text, 1, 8) || '@example.invalid', 'End',  'UserOne',     v_role_user,  v_comp_id, v_dept_id, TRUE),
        (v_user2_id, 'test.usr2.'  || substr(v_user2_id::text, 1, 8) || '@example.invalid', 'End',  'UserTwo',     v_role_user,  v_comp_id, v_dept_id, TRUE)
    ON CONFLICT (id) DO UPDATE SET
        role_id = EXCLUDED.role_id,
        company_id = EXCLUDED.company_id,
        department_id = EXCLUDED.department_id,
        is_active = TRUE;

    -- TEST 1: Provisioning RBAC Authorization & Service-Role Completion
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_sa1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    v_res := public.admin_authorize_provision(
        'test.padm.' || substr(v_prov_admin_id::text, 1, 8) || '@example.invalid',
        'Prov', 'Admin', 'admin'::public.app_role, v_dept_id, v_comp_id, NULL
    );
    IF (v_res->>'authorized')::BOOLEAN IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'TEST 1a FAILED: Super Admin was not authorized to create Admin';
    END IF;

    v_caught := FALSE;
    BEGIN
        PERFORM public.admin_provision_user(
            'test.padm.' || substr(v_prov_admin_id::text, 1, 8) || '@example.invalid',
            'ValidPass#123', 'Prov', 'Admin', 'admin'::public.app_role, v_dept_id, v_comp_id, NULL
        );
    EXCEPTION WHEN SQLSTATE '0A000' THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 1b FAILED: Expected 0A000 guard on direct SQL admin_provision_user';
    END IF;

    v_caught := FALSE;
    BEGIN
        PERFORM public.admin_complete_user_provisioning(
            v_sa1_id, v_prov_admin_id,
            'test.padm.' || substr(v_prov_admin_id::text, 1, 8) || '@example.invalid',
            'Prov', 'Admin', 'admin'::public.app_role, v_dept_id, v_comp_id, NULL
        );
    EXCEPTION WHEN insufficient_privilege THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 1c FAILED: authenticated role must not have EXECUTE on admin_complete_user_provisioning';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'service_role', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    EXECUTE 'SET LOCAL ROLE service_role';

    v_res := public.admin_complete_user_provisioning(
        v_sa1_id, v_prov_admin_id,
        'test.padm.' || substr(v_prov_admin_id::text, 1, 8) || '@example.invalid',
        'Prov', 'Admin', 'admin'::public.app_role, v_dept_id, v_comp_id, NULL
    );
    IF (v_res->>'success')::BOOLEAN IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'TEST 1d FAILED: service_role failed to complete provisioning';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    v_res := public.admin_authorize_provision(
        'test.ptch.' || substr(v_prov_tech_id::text, 1, 8) || '@example.invalid',
        'Prov', 'Tech', 'it_support'::public.app_role, v_dept_id, v_comp_id, NULL
    );
    IF (v_res->>'role_slug') <> 'it_support' THEN
        RAISE EXCEPTION 'TEST 1e FAILED: Admin should be authorized to provision it_support';
    END IF;

    v_caught := FALSE;
    BEGIN
        PERFORM public.admin_authorize_provision(
            'peer.admin@example.invalid', 'Peer', 'Admin', 'admin'::public.app_role, v_dept_id, v_comp_id, NULL
        );
    EXCEPTION WHEN insufficient_privilege THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 1f FAILED: Admin must be blocked from provisioning another Admin';
    END IF;

    -- TEST 2: Role Escalation & Self-Promotion Rejection
    v_caught := FALSE;
    BEGIN
        UPDATE public.profiles SET role_id = v_role_sa WHERE id = v_admin_id;
    EXCEPTION WHEN OTHERS THEN
        v_caught := TRUE;
    END;

    IF NOT v_caught THEN
        IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_admin_id AND role_id = v_role_sa) THEN
            RAISE EXCEPTION 'TEST 2a FAILED: Admin self-promotion to super_admin was not blocked';
        END IF;
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_tech1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    v_caught := FALSE;
    BEGIN
        PERFORM public.admin_authorize_provision(
            'unauth@example.invalid', 'No', 'Access', 'end_user'::public.app_role, v_dept_id, v_comp_id, NULL
        );
    EXCEPTION WHEN insufficient_privilege THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 2b FAILED: IT Support must be blocked from provisioning accounts';
    END IF;

    -- TEST 3: Ticket Number Anti-Spoofing, Role Isolation & Resolution-Closure
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_user1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    INSERT INTO public.tickets (
        ticket_number, requester_id, requester_name, requester_email,
        department_id, category_id, subcategory_id, subject, description, priority, status
    ) VALUES (
        'SPOOF-999999', v_user1_id, 'End UserOne', 'user1@example.invalid',
        v_dept_id, v_cat_id, v_subcat_id, 'VPN Issue', 'Cannot connect to corporate VPN', 'High', 'Closed'
    ) RETURNING id, ticket_number INTO v_ticket1_id, v_ticket1_num;

    IF v_ticket1_num !~ '^TKT-[0-9]{6}$' THEN
        RAISE EXCEPTION 'TEST 3a FAILED: Spoofed ticket_number was not overwritten (got %)', v_ticket1_num;
    END IF;

    IF (SELECT status FROM public.tickets WHERE id = v_ticket1_id) <> 'New' THEN
        RAISE EXCEPTION 'TEST 3b FAILED: End-User pre-closed ticket was not forced to New';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_user2_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    INSERT INTO public.tickets (
        requester_id, requester_name, requester_email,
        department_id, category_id, subcategory_id, subject, description, priority
    ) VALUES (
        v_user2_id, 'End UserTwo', 'user2@example.invalid',
        v_dept_id, v_cat_id, v_subcat_id, 'Printer Jam', '3rd floor printer jammed', 'Low'
    ) RETURNING id, ticket_number INTO v_ticket2_id, v_ticket2_num;

    IF v_ticket2_num <= v_ticket1_num THEN
        RAISE EXCEPTION 'TEST 3c FAILED: Expected sequential ticket_number > %, got %', v_ticket1_num, v_ticket2_num;
    END IF;

    SELECT COUNT(*) INTO v_count FROM public.tickets WHERE id = v_ticket1_id;
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'TEST 3d FAILED: End-User 2 was able to view End-User 1 ticket';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    UPDATE public.tickets SET assigned_to = v_tech1_id, status = 'In Progress' WHERE id = v_ticket1_id;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_tech2_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    SELECT COUNT(*) INTO v_count FROM public.tickets WHERE id = v_ticket1_id;
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'TEST 3e FAILED: Unassigned technician saw unassigned ticket';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_tech1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    INSERT INTO public.ticket_messages (ticket_id, author_id, author_name, body, is_internal)
    VALUES
        (v_ticket1_id, v_tech1_id, 'Tech Assigned', 'Reset VPN gateway profile; please test.', FALSE),
        (v_ticket1_id, v_tech1_id, 'Tech Assigned', 'Internal note: rotated RADIUS secret.', TRUE);

    UPDATE public.tickets SET status = 'Resolved' WHERE id = v_ticket1_id;

    v_caught := FALSE;
    BEGIN
        UPDATE public.tickets SET status = 'Closed' WHERE id = v_ticket1_id;
    EXCEPTION WHEN insufficient_privilege THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 3f FAILED: IT Support must not be able to transition ticket to Closed';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_user1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    SELECT COUNT(*) INTO v_count FROM public.ticket_messages WHERE ticket_id = v_ticket1_id AND is_internal = TRUE;
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'TEST 3g FAILED: End-User was able to read private internal work note!';
    END IF;

    UPDATE public.tickets SET status = 'Closed' WHERE id = v_ticket1_id;

    -- TEST 4: Deactivation Locks Out Unexpired JWT & Preserves History
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    PERFORM public.admin_set_user_active_status(v_user1_id, FALSE, 'Offboarding test');

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_user1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    SELECT COUNT(*) INTO v_count FROM public.tickets;
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'TEST 4a FAILED: Deactivated user with unexpired JWT could still SELECT tickets!';
    END IF;

    -- TEST 5: Permanent Deletion Guards & Cascade History Preservation
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    v_caught := FALSE;
    BEGIN
        PERFORM public.admin_delete_user(v_sa1_id, 'Unauthorized Super Admin delete attempt by Admin');
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 5a FAILED: Admin deletion of Super Admin was not blocked with P0001';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_sa1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    v_caught := FALSE;
    BEGIN
        PERFORM public.admin_delete_user(v_sa1_id, 'Self delete attempt');
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 5b FAILED: Super Admin self-delete was not blocked with P0001';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('app.audit_actor_id', v_sa1_id::TEXT, true);
    PERFORM set_config('app.audit_reason', 'Verified GDPR deletion test', true);

    DELETE FROM auth.users WHERE id = v_user1_id;

    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user1_id) THEN
        RAISE EXCEPTION 'TEST 5c FAILED: Profile was not removed on auth.users cascade';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.tickets
        WHERE id = v_ticket1_id AND requester_id IS NULL AND requester_name = 'End UserOne'
    ) THEN
        RAISE EXCEPTION 'TEST 5d FAILED: Ticket history was lost or requester_id not SET NULL';
    END IF;

    SELECT COUNT(*) INTO v_count FROM public.ticket_messages WHERE ticket_id = v_ticket1_id;
    IF v_count <> 2 THEN
        RAISE EXCEPTION 'TEST 5e FAILED: Expected 2 ticket messages preserved after user deletion, found %', v_count;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.audit_logs
        WHERE action = 'account_deleted' AND entity_id = v_user1_id::TEXT AND actor_id = v_sa1_id
    ) THEN
        RAISE EXCEPTION 'TEST 5f FAILED: account_deleted audit log entry missing';
    END IF;

    RAISE NOTICE 'ALL 5 SECURITY & WORKFLOW TEST GROUPS PASSED CLEANLY. Rolling back transaction.';
END $$;

ROLLBACK;

