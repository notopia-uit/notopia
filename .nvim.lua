local lsp = vim.lsp
local map = vim.keymap.set
local root = vim.fn.fnamemodify(debug.getinfo(1, "S").source:sub(2), ":p:h")
local uri_root = vim.uri_from_fname(root)
local lsp_watchfile = vim.lsp._watchfiles

vim.env.IS_EDITOR = "true"

local project_root = root
local sops_group = vim.api.nvim_create_augroup("NotopiaSops", { clear = true })
local sops_prefix = vim.fs.normalize(project_root .. "/deploy/k8s/clusters") .. "/"
local sops_keyfile = vim.fn.expand("~/projects/homelab/secret/age.agekey")

vim.api.nvim_create_autocmd({ "BufReadPost", "BufNewFile" }, {
	group = sops_group,
	callback = function(event)
		local filename = vim.fs.normalize(vim.api.nvim_buf_get_name(event.buf))
		if filename:sub(1, #sops_prefix) ~= sops_prefix or not filename:match("%.sops%.ya?ml$") then
			return
		end

		local buffer = event.buf
		local decrypted = true
		if event.event ~= "BufNewFile" then
			for _, line in ipairs(vim.api.nvim_buf_get_lines(buffer, 0, -1, false)) do
				if line:match("^sops:%s*") or line:find("ENC%[AES256_GCM,") then
					decrypted = false
					break
				end
			end
		end
		vim.bo[buffer].swapfile = false
		vim.bo[buffer].undofile = false

		local function run_sops(args, input)
			local result = vim
				.system(args, {
					stdin = input,
					text = true,
					env = { SOPS_AGE_KEY_FILE = sops_keyfile },
				})
				:wait()
			if result.code ~= 0 then
				error("SOPS failed: " .. (result.stderr or "unknown error"))
			end
			return result.stdout
		end

		local function contents()
			return table.concat(vim.api.nvim_buf_get_lines(buffer, 0, -1, false), "\n") .. "\n"
		end

		map("n", "<localleader>d", function()
			if decrypted then
				return
			end
			if vim.bo[buffer].modified then
				error("Discard changes before decrypting")
			end
			local plaintext = run_sops({ "sops", "decrypt", "--input-type", "yaml", "--output-type", "yaml" }, contents())
			vim.api.nvim_buf_set_lines(buffer, 0, -1, false, vim.split(plaintext:gsub("\n$", ""), "\n", { plain = true }))
			decrypted = true
			vim.bo[buffer].modified = false
		end, { buffer = buffer, desc = "SOPS | Decrypt in buffer" })

		vim.api.nvim_create_autocmd("BufWriteCmd", {
			group = sops_group,
			buffer = buffer,
			callback = function(write_event)
				if vim.fs.normalize(vim.fn.fnamemodify(write_event.match, ":p")) ~= filename then
					error("Saving a SOPS buffer to another file is not supported")
				end
				if not decrypted then
					if not vim.bo[buffer].modified then
						return
					end
					error("Decrypt the SOPS buffer before editing or saving")
				end
				local ciphertext = run_sops({
					"sops",
					"--config",
					project_root .. "/.sops.yaml",
					"encrypt",
					"--filename-override",
					filename,
					"--input-type",
					"yaml",
					"--output-type",
					"yaml",
				}, contents())
				local uv = vim.uv
				local file, temporary = assert(uv.fs_mkstemp(filename .. ".XXXXXX"))
				local ok, err = pcall(function()
					local existing = uv.fs_stat(filename)
					if existing then
						assert(uv.fs_fchmod(file, existing.mode % 512))
					end
					local written = assert(uv.fs_write(file, ciphertext, 0))
					assert(written == #ciphertext, "Incomplete SOPS file write")
					assert(uv.fs_close(file))
					file = nil
					assert(uv.fs_rename(temporary, filename))
				end)
				if file then
					uv.fs_close(file)
				end
				if not ok then
					uv.fs_unlink(temporary)
					error(err)
				end
				vim.bo[buffer].modified = false
			end,
		})

		vim.api.nvim_create_autocmd({ "FileWriteCmd", "FileAppendCmd" }, {
			group = sops_group,
			buffer = buffer,
			callback = function()
				error("Writing a SOPS buffer to another file is not supported")
			end,
		})

		map("n", "<localleader>e", function()
			if not decrypted then
				return
			end
			vim.cmd.write()
			vim.api.nvim_buf_set_lines(buffer, 0, -1, false, vim.fn.readfile(filename))
			decrypted = false
			vim.bo[buffer].modified = false
		end, { buffer = buffer, desc = "SOPS | Encrypt and close plaintext buffer" })
	end,
})

vim.filetype.add({
	filename = {
		["project.json"] = "jsonc",
	},
})

-- For toggle
local enable_lsp_watchfile = false

local allowed_linked_editing_range_clients = {
	html = true,
	tsc = true,
}

lsp.config("*", {
	capabilities = {
		workspace = {
			didChangeWatchedFiles = {
				dynamicRegistration = enable_lsp_watchfile,
			},
		},
	},
} --[[@as vim.lsp.Config]])

if enable_lsp_watchfile and lsp_watchfile then
	local glob = vim.glob
	lsp_watchfile._poll_exclude_pattern = lsp_watchfile._poll_exclude_pattern
		+ glob.to_lpeg(string.format("%s/submodule/**", root))
		+ glob.to_lpeg(string.format("%s/deploy/**", root))
		+ glob.to_lpeg(string.format("%s/http/**", root))
		+ glob.to_lpeg(string.format("%s/.nx/**", root))
		+ glob.to_lpeg(string.format("%s/.agent/**", root))
		+ glob.to_lpeg(string.format("%s/.claude/**", root))
		+ glob.to_lpeg("**/.next/**")
		+ glob.to_lpeg("**/dist/**")
		+ glob.to_lpeg("**/build/**")
		+ glob.to_lpeg("**/__debug*")
end

vim.api.nvim_create_autocmd("LspAttach", {
	---@param args vim.api.keyset.create_autocmd.callback_args | {data: vim.event.lspattach.data}
	callback = function(args)
		local client = lsp.get_client_by_id(args.data.client_id)
		assert(client, "LSP client not found")
		if not allowed_linked_editing_range_clients[client.name] then
			return
		end
		lsp.linked_editing_range.enable(true, {
			client_id = args.data.client_id,
		})
	end,
})

lsp.config("yamlls", {
	---@module 'lspconfig'
	---@type lspconfig.settings.yamlls
	settings = {
		yaml = {
			schemas = {
				kubernetes = {
					"deploy/k8s/**/*.yaml",
				},
			},
			kubernetesCRDStore = {
				enable = true,
				url = "https://schemas.fluxoperator.dev/catalog",
			},
			-- kubernetesVersion = "1.36.1",
			--[[
      customTags = {
        "!Condition sequence",
        "!Context scalar",
        "!Enumerate sequence",
        "!Env scalar",
        "!File scalar",
        "!File sequence",
        "!Find sequence",
        "!Format sequence",
        "!If sequence",
        "!Index scalar",
        "!KeyOf scalar",
        "!Value scalar",
        "!AtIndex scalar",
      },
		--]]
		},
	},
} --[[@as vim.lsp.Config]])

lsp.config("gopls", {
	---@module 'lspconfig'
	---@type lspconfig.settings.gopls
	settings = {
		gopls = {
			buildFlags = {
				"-tags",
				"integration",
			},
		},
	},
	root_dir = function(_, on_dir)
		on_dir(root)
	end,
} --[[@as vim.lsp.Config]])

lsp.config("golangci_lint_ls", {
	root_dir = function(_, on_dir)
		on_dir(root)
	end,
} --[[@as vim.lsp.Config]])

lsp.config("tailwindcss", {
	cmd = { "tailwindcss-language-server", "--stdio" },
	root_dir = function(bufnr, on_dir)
		local fname = vim.api.nvim_buf_get_name(bufnr)
		local allowed_paths = {
			"apps/web",
			"apps/test-editor",
			"packages/ui",
		}
		local is_allowed = false
		for _, path in ipairs(allowed_paths) do
			if fname:match(path) then
				is_allowed = true
				break
			end
		end
		if not is_allowed then
			return
		end
		on_dir(root)
	end,
	---@module 'lspconfig'
	---@type lspconfig.settings.tailwindcss
	settings = {
		tailwindCSS = {
			files = {
				exclude = {
					"**/.git/**",
					"**/node_modules/**",
					"**/dist/**",
					"**/build/**",
				},
			},
			experimental = {
				configFile = {
					["apps/web/app/globals.css"] = "apps/web/app/**",
					["packages/ui/src/globals.css"] = "packages/ui/src/**",
				},
			},
		},
	},
	capabilities = {
		workspace = {
			didChangeWatchedFiles = {
				dynamicRegistration = false,
			},
		},
	},
} --[[@as vim.lsp.Config]])

lsp.config("twcssls", {
	cmd = { "mise", "exec", "npm@tailwindcss/language-server", "--", "css-language-server", "--stdio" },
	root_dir = function(_, on_dir)
		on_dir(root)
	end,
	workspace_folders = {
		{
			name = "web",
			uri = string.format("%s/apps/web", uri_root),
		},
		{
			name = "ui",
			uri = string.format("%s/packages/ui", uri_root),
		},
	},
} --[[@as vim.lsp.Config]])

lsp.config("tsc", {
	cmd = { "tsc", "--lsp", "--stdio" },
	root_dir = function(_, on_dir)
		on_dir(root)
	end,
	---@type lspconfig.settings.vtsls
	settings = {
		javascript = {
			format = {
				enable = false,
			},
		},
		typescript = {
			format = {
				enable = false,
			},
			preferences = {
				importModuleSpecifier = "shortest",
				importModuleSpecifierEnding = "minimal",
			},
		},
	},
	on_attach = function(client)
		client.server_capabilities.documentFormattingProvider = false
		client.server_capabilities.documentRangeFormattingProvider = false
	end,
} --[[@as vim.lsp.Config]])

lsp.config.nestjs_doctor = {
	name = "nestjs_doctor",
	cmd = { "nestjs-doctor-lsp", "--stdio" },
	filetypes = { "typescript" },
	root_dir = function(bufnr, on_dir)
		local fname = vim.api.nvim_buf_get_name(bufnr)
		local allowed_paths = {
			"apps/document",
			"apps/search-worker",
		}
		local is_allowed = false
		for _, path in ipairs(allowed_paths) do
			if fname:match(path) then
				is_allowed = true
				break
			end
		end
		if not is_allowed then
			return
		end
		on_dir(root)
	end,
	workspace_required = true,
	init_options = {
		nestjsDoctor = {
			enable = true,
			scanOnSave = true,
			scanOnOpen = true,
		},
	},
	flags = {
		debounce_text_changes = 2000,
	},
}

lsp.config("oxlint", {
	cmd = { "./node_modules/.bin/oxlint", "--lsp" },
	root_dir = function(_, on_dir)
		on_dir(root)
	end,
	before_init = function(params, config)
		params.initializationOptions = config.init_options
	end,
	init_options = {
		{
			workspaceUri = string.format("%s/packages/ui", uri_root),
			options = {
				configPath = string.format("%s/packages/ui/oxlint.config.ts", root),
				fixKind = "all",
				run = "onSave",
				typeAware = false,
			},
		},
		{
			workspaceUri = string.format("%s/packages/lib", uri_root),
			options = {
				configPath = string.format("%s/packages/lib/oxlint.config.ts", root),
				fixKind = "all",
				run = "onSave",
				typeAware = false,
			},
		},
		{
			workspaceUri = string.format("%s/packages/lib-server", uri_root),
			options = {
				configPath = string.format("%s/packages/lib-server/oxlint.config.ts", root),
				fixKind = "all",
				run = "onSave",
				typeAware = false,
			},
		},
		{
			workspaceUri = string.format("%s/apps/web", uri_root),
			options = {
				configPath = string.format("%s/apps/web/oxlint.config.ts", root),
				fixKind = "all",
				run = "onSave",
				typeAware = false,
			},
		},
		{
			workspaceUri = string.format("%s/apps/api-web", uri_root),
			options = {
				configPath = string.format("%s/apps/api-web/oxlint.config.ts", root),
				fixKind = "all",
				run = "onSave",
				typeAware = false,
			},
		},
		{
			workspaceUri = string.format("%s/apps/document", uri_root),
			options = {
				configPath = string.format("%s/apps/document/oxlint.config.ts", root),
				fixKind = "all",
				run = "onSave",
				typeAware = false,
			},
		},
		{
			workspaceUri = string.format("%s/apps/search-worker", uri_root),
			options = {
				configPath = string.format("%s/apps/search-worker/oxlint.config.ts", root),
				fixKind = "all",
				run = "onSave",
				typeAware = false,
			},
		},
		{
			workspaceUri = string.format("%s/apps/ai", uri_root),
			options = {
				configPath = string.format("%s/apps/ai/oxlint.config.ts", root),
				fixKind = "all",
				run = "onSave",
				typeAware = false,
			},
		},
	},
	workspace_folders = {
		{
			name = "ui",
			uri = string.format("%s/packages/ui", uri_root),
		},
		{
			name = "lib",
			uri = string.format("%s/packages/lib", uri_root),
		},
		{
			name = "lib-server",
			uri = string.format("%s/packages/lib-server", uri_root),
		},
		{
			name = "web",
			uri = string.format("%s/apps/web", uri_root),
		},
		{
			name = "api-web",
			uri = string.format("%s/apps/api-web", uri_root),
		},
		{
			name = "document",
			uri = string.format("%s/apps/document", uri_root),
		},
		{
			name = "search-worker",
			uri = string.format("%s/apps/search-worker", uri_root),
		},
		{
			name = "ai",
			uri = string.format("%s/apps/ai", uri_root),
		},
	},
	on_attach = function(client, bufnr)
		vim.api.nvim_buf_create_user_command(bufnr, "LspOxlintFixAll", function()
			client:exec_cmd({
				title = "Apply Oxlint automatic fixes",
				command = "oxc.fixAll",
				arguments = { { uri = vim.uri_from_bufnr(bufnr) } },
			})
		end, {
			desc = "Apply Oxlint automatic fixes",
		})
		-- vim.api.nvim_create_autocmd("BufWritePre", {
		--   buffer = bufnr,
		--   command = "LspOxlintFixAll",
		-- })
	end,
} --[[@as vim.lsp.Config]])

lsp.config("oxfmt", {
	filetypes = {
		"css",
		"handlebars",
		"html",
		"javascript",
		"javascriptreact",
		"json",
		"json5",
		"jsonc",
		"less",
		"markdown",
		"scss",
		"toml",
		"typescript",
		"typescriptreact",
		"vue",
		"yaml",
		"yaml.github",
	},
	cmd = { "./node_modules/.bin/oxfmt", "--lsp", "--config", ".oxfmtrc.jsonc" },
	root_dir = function(_, on_dir)
		on_dir(root)
	end,
} --[[@as vim.lsp.Config]])

lsp.config("harper_ls", {
	capabilities = {
		workspace = {
			didChangeWatchedFiles = {
				dynamicRegistration = false,
				relativePatternSupport = false,
			},
		},
	},
} --[[@as vim.lsp.Config]])

lsp.enable({
	"bashls",
	"buf_ls",
	"ecfg",
	"emmet_language_server",
	"gh_actions_ls",
	"golangci_lint_ls",
	"gopls",
	"helm_ls",
	"jsonls",
	"jsonls",
	"lua_ls",
	"nxls",
	"oxfmt",
	"oxlint",
	"redocly_ls",
	"tailwindcss",
	"taplo",
	"tsc",
	"twcssls",
	"yamlls",
	"yamlls",
	-- "harper_ls",
	-- "nestjs_doctor",
})

map("n", "<localleader>b", function()
	vim.ui.select({
		"none",
		"integration",
		"wireinject",
		"integration,wireinject",
	}, {
		prompt = "Select gopls build tag",
	}, function(tag)
		if not tag then
			return
		end
		local clients = lsp.get_clients({ name = "gopls" })
		for client in vim.iter(clients) do ---@cast client vim.lsp.Client
			client:stop()
		end
		lsp.config.gopls = {
			settings = {
				gopls = {
					buildFlags = tag ~= "none" and {
						"-tags",
						tag,
					} or {},
				},
			},
		}
		lsp.start(lsp.config["gopls"])
	end)
end, { desc = "LSP | Switch buildFlags", silent = true })

local function restart_lsp_client(client_name)
	local clients = lsp.get_clients({ name = client_name, bufnr = 0 })
	for client in vim.iter(clients) do ---@cast client vim.lsp.Client
		client:stop()
	end
	lsp.start(lsp.config[client_name])
end

map("n", "<localleader>lrt", function()
	restart_lsp_client("tsgo")
end, { desc = "LSP | Restart tsgo", silent = true })

map("n", "<localleader>lrc", function()
	restart_lsp_client("twcssls")
end, { desc = "LSP | Restart twcssls", silent = true })

map("n", "<localleader>lro", function()
	restart_lsp_client("oxlint")
end, { desc = "LSP | Restart oxlint", silent = true })

map("n", "<localleader>lrO", function()
	restart_lsp_client("oxfmt")
end, { desc = "LSP | Restart oxfmt", silent = true })

map("n", "<localleader>lrg", function()
	restart_lsp_client("gopls")
end, { desc = "LSP | Restart gopls", silent = true })

map("n", "<localleader>lrG", function()
	restart_lsp_client("golangci_lint_ls")
end, { desc = "LSP | Restart golangci_lint_ls", silent = true })

map("n", "<localleader>lrr", function()
	restart_lsp_client("redocly_ls")
end, { desc = "LSP | Restart redocly_ls", silent = true })

vim.o.backupcopy = "yes" -- https://github.com/nrwl/nx/issues/20622
vim.opt.isfname:append("{,},@")

-- This is just a custom config of us, uitdots/nvim
vim.g.snack_exclude_find = {
	"trshpuppy-obsidian-notes/",
	"apps/search-worker/fixtures/data/",
	"fixture-data/", -- Wtf AI? why incosistent
	"tmp/",
	"out-tsc/",
	"coverage/",
}

vim.filetype.add({
	pattern = {
		["api/billing/components/.*%.yaml"] = "yaml.openapi",
		["api/billing/paths/.*%.yaml"] = "yaml.openapi",
		["api/document/components/.*%.yaml"] = "yaml.openapi",
		["api/document/paths/.*%.yaml"] = "yaml.openapi",
		["api/note/components/.*%.yaml"] = "yaml.openapi",
		["api/note/paths/.*%.yaml"] = "yaml.openapi",
		["api/common/components/.*%.yaml"] = "yaml.openapi",
		["api/share/components/.*%.yaml"] = "yaml.openapi",
		["api/.*/openapi%.yaml"] = "yaml.openapi",
		["api/openapi%.yaml"] = "yaml.openapi",
	},
})

local function track_may_progress()
	local start_date = os.time({ year = 2026, month = 9, day = 1, hour = 0 })
	local end_date = os.time({ year = 2026, month = 12, day = 28, hour = 23, min = 59 })
	local now = os.time()

	local total_duration = os.difftime(end_date, start_date)
	local seconds_in_day = 24 * 60 * 60

	local elapsed_sec = os.difftime(now, start_date)
	local remaining_sec = os.difftime(end_date, now)

	if elapsed_sec < 0 then
		elapsed_sec = 0
	end
	if remaining_sec < 0 then
		remaining_sec = 0
	end

	local days_elapsed = math.floor(elapsed_sec / seconds_in_day)
	local days_remaining = math.ceil(remaining_sec / seconds_in_day)
	local percentage = math.min(100, math.max(0, (elapsed_sec / total_duration) * 100))

	local msg =
		string.format("Passed: %d day(s)\nLeft: %d day(s)\nProgress: %.1f%%", days_elapsed, days_remaining, percentage)

	local level = vim.log.levels.INFO
	if percentage >= 99 then
		level = vim.log.levels.ERROR
		msg = msg .. "\nIt's the final countdown! We have to submit this right now"
	elseif percentage >= 98 then
		level = vim.log.levels.ERROR
		msg = msg .. "\nThe deadline is upon us! We have to submit this immediately"
	elseif percentage >= 97 then
		level = vim.log.levels.ERROR
		msg = msg .. "\nIt's the last minute! We have to submit this right now!"
	elseif percentage >= 95 then
		level = vim.log.levels.ERROR
		msg = msg .. "\nThe deadline is here! We have to submit this immediately!"
	elseif percentage >= 90 then
		level = vim.log.levels.ERROR
		msg = msg .. "\nThis is the final stretch! We have to finish this right now!"
	elseif percentage >= 85 then
		level = vim.log.levels.ERROR
		msg = msg .. "\nThe clock is ticking! We have to finish this immediately!"
	elseif percentage >= 80 then
		level = vim.log.levels.ERROR
		msg = msg .. "\nTime's running out! May is ending soon!"
	elseif percentage >= 75 then
		level = vim.log.levels.ERROR
		msg = msg .. "\nWe really need to move quickly to meet the 5 p.m. cutoff"
	elseif percentage >= 70 then
		level = vim.log.levels.ERROR
		msg = msg .. "\nWe're in the eleventh hour, so it’s crunch time to finish this"
	elseif percentage >= 60 then
		level = vim.log.levels.WARN
		msg = msg .. "\nWith the deadline looming, we have to accelerate our submission process"
	elseif percentage >= 50 then
		level = vim.log.levels.WARN
		msg = msg .. "\nWe are down to the wire on this project, so we need to wrap it up immediately"
	elseif percentage >= 40 then
		level = vim.log.levels.WARN
		msg = msg .. "\nHurry up! May is almost over!"
	end
	vim.notify(msg, level, { title = "Progress" })
end

local progress_augroup = vim.api.nvim_create_augroup("MayProgress", { clear = true })

---@type integer
local progress_ev

progress_ev = vim.api.nvim_create_autocmd("VimEnter", {
	group = progress_augroup,
	callback = function()
		vim.schedule(track_may_progress)
		vim.api.nvim_del_autocmd(progress_ev)
	end,
})
