--[[
	OBBY AVENTURA - Script del servidor
	Pégalo como "Script" dentro de ServerScriptService.
	Construye el mapa completo automáticamente al iniciar el juego:
	saltos, lava, barras giratorias, plataformas que desaparecen y escaleras.
	Incluye checkpoints, monedas, tabla de puntos y guardado de progreso.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")
local DataStoreService = game:GetService("DataStoreService")

----------------------------------------------------------------------
-- CONFIGURACIÓN (cambia estos valores a tu gusto)
----------------------------------------------------------------------
local CONFIG = {
	ETAPAS = 12,               -- cuántas etapas tiene el obby
	SEMILLA = 2026,            -- cambia el número para generar otro mapa
	MONEDAS_POR_META = 25,     -- premio por terminar el obby
	SEGUNDOS_MONEDA = 10,      -- tiempo en que reaparece una moneda
	GUARDAR_PROGRESO = true,   -- guarda Etapa y Monedas entre partidas
}

local COLORES = {
	Color3.fromRGB(0, 170, 255),
	Color3.fromRGB(170, 85, 255),
	Color3.fromRGB(255, 120, 200),
	Color3.fromRGB(255, 200, 0),
	Color3.fromRGB(0, 220, 140),
	Color3.fromRGB(255, 140, 40),
}
local COLOR_LAVA = Color3.fromRGB(255, 60, 30)

-- ARTÍCULOS DE LA TIENDA (puedes cambiar nombres y precios)
local ARTICULOS = {
	{ Id = "Luz",        Nombre = "Aura brillante",   Icono = "💡", Precio = 10, Descripcion = "Brillas con una luz de color" },
	{ Id = "Rastro",     Nombre = "Rastro arcoíris",  Icono = "🌈", Precio = 20, Descripcion = "Dejas un rastro de colores al correr" },
	{ Id = "Velocidad",  Nombre = "Zapatillas veloces", Icono = "⚡", Precio = 50, Descripcion = "Corres un 50% más rápido" },
	{ Id = "SuperSalto", Nombre = "Súper salto",      Icono = "🦘", Precio = 80, Descripcion = "Saltas mucho más alto" },
}
local ARTICULO_POR_ID = {}
for i, a in ipairs(ARTICULOS) do
	a.Orden = i
	ARTICULO_POR_ID[a.Id] = a
end

local rng = Random.new(CONFIG.SEMILLA)

----------------------------------------------------------------------
-- EVENTOS REMOTOS (servidor <-> pantalla del jugador)
----------------------------------------------------------------------
local remotos = ReplicatedStorage:FindFirstChild("ObbyRemotos") or Instance.new("Folder")
remotos.Name = "ObbyRemotos"
remotos.Parent = ReplicatedStorage

local function remoto(nombre)
	local r = remotos:FindFirstChild(nombre) or Instance.new("RemoteEvent")
	r.Name = nombre
	r.Parent = remotos
	return r
end
local notificar = remoto("Notificar")
local reiniciar = remoto("Reiniciar")
local comprar = remoto("Comprar")
local equipar = remoto("Equipar")
local abrirTienda = remoto("AbrirTienda")

-- El catálogo se publica en ReplicatedStorage para que la pantalla lo muestre
local catalogo = remotos:FindFirstChild("Catalogo") or Instance.new("Folder")
catalogo.Name = "Catalogo"
catalogo:ClearAllChildren()
catalogo.Parent = remotos
for _, a in ipairs(ARTICULOS) do
	local c = Instance.new("Configuration")
	c.Name = a.Id
	for _, campo in ipairs({ "Nombre", "Icono", "Precio", "Descripcion", "Orden" }) do
		c:SetAttribute(campo, a[campo])
	end
	c.Parent = catalogo
end

----------------------------------------------------------------------
-- UTILIDADES
----------------------------------------------------------------------
local viejo = workspace:FindFirstChild("ObbyMapa")
if viejo then viejo:Destroy() end
local mapa = Instance.new("Folder")
mapa.Name = "ObbyMapa"
mapa.Parent = workspace

local function crearParte(props)
	local p = Instance.new(props.Clase or "Part")
	p.Anchored = true
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.Material = Enum.Material.SmoothPlastic
	for k, v in pairs(props) do
		if k ~= "Clase" and k ~= "Parent" then
			p[k] = v
		end
	end
	p.Parent = props.Parent or mapa
	return p
end

-- Crea una plataforma cuya superficie superior queda en "arriba" (Vector3)
local function plataforma(arriba, tamano, color, nombre)
	return crearParte({
		Name = nombre or "Plataforma",
		Size = tamano,
		Position = arriba - Vector3.new(0, tamano.Y / 2, 0),
		Color = color,
	})
end

local function humanoideDe(hit)
	local modelo = hit:FindFirstAncestorOfClass("Model")
	if not modelo then return nil end
	local hum = modelo:FindFirstChildOfClass("Humanoid")
	if hum and hum.Health > 0 then
		return hum, modelo
	end
	return nil
end

local function jugadorDe(hit)
	local hum, modelo = humanoideDe(hit)
	if not hum then return nil end
	return Players:GetPlayerFromCharacter(modelo)
end

local function hacerMortal(parte)
	parte.Material = Enum.Material.Neon
	parte.Color = COLOR_LAVA
	parte.Touched:Connect(function(hit)
		local hum = humanoideDe(hit)
		if hum then hum.Health = 0 end
	end)
end

local function etiqueta(parte, texto, color)
	local bb = Instance.new("BillboardGui")
	bb.Size = UDim2.fromOffset(220, 60)
	bb.StudsOffset = Vector3.new(0, 6, 0)
	bb.AlwaysOnTop = false
	bb.MaxDistance = 120
	bb.Parent = parte
	local t = Instance.new("TextLabel")
	t.Size = UDim2.fromScale(1, 1)
	t.BackgroundTransparency = 1
	t.Text = texto
	t.TextScaled = true
	t.Font = Enum.Font.FredokaOne
	t.TextColor3 = color or Color3.new(1, 1, 1)
	t.TextStrokeTransparency = 0.2
	t.Parent = bb
end

----------------------------------------------------------------------
-- OBJETOS ANIMADOS
----------------------------------------------------------------------
local giratorios = {} -- { parte, centro, velocidad }
local monedas = {}    -- { parte, base }

local function crearMoneda(arriba)
	local base = arriba + Vector3.new(0, 2.5, 0)
	local m = crearParte({
		Name = "Moneda",
		Shape = Enum.PartType.Cylinder,
		Size = Vector3.new(0.4, 3, 3),
		Position = base,
		Color = Color3.fromRGB(255, 210, 0),
		Material = Enum.Material.Neon,
		CanCollide = false,
	})
	local activa = true
	m.Touched:Connect(function(hit)
		if not activa then return end
		local jugador = jugadorDe(hit)
		local stats = jugador and jugador:FindFirstChild("leaderstats")
		if not stats then return end
		activa = false
		stats.Monedas.Value += 1
		m.Transparency = 1
		task.wait(CONFIG.SEGUNDOS_MONEDA)
		m.Transparency = 0
		activa = true
	end)
	table.insert(monedas, { parte = m, base = base })
end

local function hacerDesaparecer(parte, retraso)
	local ocupada = false
	local original = parte.Transparency
	parte.Touched:Connect(function(hit)
		if ocupada or not humanoideDe(hit) then return end
		ocupada = true
		TweenService:Create(parte, TweenInfo.new(retraso), { Transparency = 0.85 }):Play()
		task.wait(retraso)
		parte.CanCollide = false
		parte.Transparency = 1
		task.wait(3)
		parte.CanCollide = true
		parte.Transparency = original
		ocupada = false
	end)
end

----------------------------------------------------------------------
-- SECCIONES DE OBSTÁCULOS
-- Cada sección recibe "cursor" (borde delantero de la última plataforma,
-- a la altura de su superficie) y devuelve el nuevo cursor.
-- "dif" va de 0 (fácil) a 1 (difícil).
----------------------------------------------------------------------
local Secciones = {}

function Secciones.Saltos(cursor, dif, color)
	local pos = cursor
	for i = 1, 6 do
		local hueco = 4 + dif * 4 + rng:NextNumber(0, 1)
		local lado = 6 - dif * 2.5
		local x = math.clamp(pos.X + rng:NextNumber(-4, 4), -12, 12)
		local arriba = Vector3.new(x, pos.Y + rng:NextNumber(0, 1.2), pos.Z + hueco + lado / 2)
		plataforma(arriba, Vector3.new(lado, 1, lado), color, "Salto")
		if i == 3 then crearMoneda(arriba) end
		pos = Vector3.new(x, arriba.Y, arriba.Z + lado / 2)
	end
	return pos
end

function Secciones.Lava(cursor, dif, color)
	local cantidad = 4 + math.floor(dif * 3)
	local largo = 8 * cantidad + 8
	local ancho = 10 - dif * 4
	local inicioZ = cursor.Z + 3
	plataforma(Vector3.new(cursor.X, cursor.Y, inicioZ + largo / 2), Vector3.new(ancho, 1, largo), color, "Pasillo")
	local fondo = 2 + dif * 2.5
	for i = 1, cantidad do
		local franja = crearParte({
			Name = "Lava",
			Size = Vector3.new(ancho, 0.6, fondo),
			Position = Vector3.new(cursor.X, cursor.Y + 0.3, inicioZ + 8 * i),
		})
		hacerMortal(franja)
	end
	crearMoneda(Vector3.new(cursor.X, cursor.Y, inicioZ + 8 * cantidad + 4))
	return Vector3.new(cursor.X, cursor.Y, inicioZ + largo)
end

function Secciones.Giratorio(cursor, dif, color, etapa)
	local radio = 12
	local centro = Vector3.new(cursor.X, cursor.Y, cursor.Z + 2 + radio)
	crearParte({
		Name = "Disco",
		Shape = Enum.PartType.Cylinder,
		Size = Vector3.new(1, radio * 2, radio * 2),
		CFrame = CFrame.new(centro - Vector3.new(0, 0.5, 0)) * CFrame.Angles(0, 0, math.rad(90)),
		Color = color,
	})
	crearParte({
		Name = "Eje",
		Shape = Enum.PartType.Cylinder,
		Size = Vector3.new(4, 2, 2),
		CFrame = CFrame.new(centro + Vector3.new(0, 2, 0)) * CFrame.Angles(0, 0, math.rad(90)),
		Color = Color3.fromRGB(60, 60, 60),
	})
	local barra = crearParte({
		Name = "BarraGiratoria",
		Size = Vector3.new(radio * 2 - 1, 1.2, 1.2),
		Position = centro + Vector3.new(0, 1.2, 0),
		CanCollide = false,
	})
	hacerMortal(barra)
	local sentido = (etapa % 2 == 0) and 1 or -1
	table.insert(giratorios, {
		parte = barra,
		centro = centro + Vector3.new(0, 1.2, 0),
		velocidad = (1.2 + dif * 1.6) * sentido,
	})
	crearMoneda(centro + Vector3.new(radio * 0.6, 0, 0))
	return Vector3.new(cursor.X, cursor.Y, centro.Z + radio)
end

function Secciones.Desaparecen(cursor, dif, color)
	local pos = cursor
	for i = 1, 6 do
		local hueco = 3 + dif * 2
		local arriba = Vector3.new(pos.X, pos.Y, pos.Z + hueco + 2.5)
		local p = plataforma(arriba, Vector3.new(5, 1, 5), color, "Desaparece")
		p.Material = Enum.Material.Glass
		p.Transparency = 0.3
		hacerDesaparecer(p, 0.5 + (1 - dif) * 0.7)
		if i == 4 then crearMoneda(arriba) end
		pos = Vector3.new(pos.X, arriba.Y, arriba.Z + 2.5)
	end
	return pos
end

function Secciones.Escalera(cursor, dif, color)
	local alto = 12 + math.floor(dif * 4) * 2
	local base = Vector3.new(cursor.X, cursor.Y, cursor.Z + 3 + 4)
	plataforma(base, Vector3.new(8, 1, 8), color, "BaseEscalera")
	local frenteBase = base.Z + 4
	crearParte({
		Clase = "TrussPart",
		Name = "Escalera",
		Size = Vector3.new(2, alto + 2, 2),
		Position = Vector3.new(cursor.X, cursor.Y + (alto + 2) / 2, frenteBase + 1),
		Color = Color3.fromRGB(90, 90, 90),
	})
	local arriba = Vector3.new(cursor.X, cursor.Y + alto, frenteBase + 2 + 4)
	plataforma(arriba, Vector3.new(8, 1, 8), color, "CimaEscalera")
	crearMoneda(arriba)
	return Vector3.new(cursor.X, arriba.Y, arriba.Z + 4)
end

local ORDEN = { "Saltos", "Lava", "Giratorio", "Desaparecen", "Escalera" }

----------------------------------------------------------------------
-- CONSTRUIR EL MAPA
----------------------------------------------------------------------
local inicio = Vector3.new(0, 20, 0)
local spawn = Instance.new("SpawnLocation")
spawn.Name = "Inicio"
spawn.Anchored = true
spawn.Size = Vector3.new(16, 1, 16)
spawn.CFrame = CFrame.new(inicio) * CFrame.Angles(0, math.pi, 0) -- mirando hacia +Z
spawn.Duration = 0
spawn.Neutral = true
spawn.Color = Color3.fromRGB(255, 255, 255)
spawn.Material = Enum.Material.SmoothPlastic
spawn.Parent = mapa
etiqueta(spawn, "¡OBBY AVENTURA!", Color3.fromRGB(255, 220, 60))

-- Puesto de la tienda en la zona de inicio
local puesto = crearParte({
	Name = "PuestoTienda",
	Size = Vector3.new(4, 5, 2),
	Position = inicio + Vector3.new(6, 3, -4),
	Color = Color3.fromRGB(255, 190, 0),
	Material = Enum.Material.Neon,
})
etiqueta(puesto, "🛒 TIENDA", Color3.fromRGB(255, 240, 150))
local aviso = Instance.new("ProximityPrompt")
aviso.ActionText = "Abrir tienda"
aviso.ObjectText = "Tienda"
aviso.MaxActivationDistance = 12
aviso.RequiresLineOfSight = false
aviso.Parent = puesto
aviso.Triggered:Connect(function(jugador)
	abrirTienda:FireClient(jugador)
end)

-- Suelo de lava para quien se caiga
hacerMortal(crearParte({
	Name = "LavaInferior",
	Size = Vector3.new(2048, 2, 2048),
	Position = Vector3.new(0, 6, 400),
	CanCollide = true,
}))

local checkpoints = {} -- checkpoints[n] = parte
local cursor = inicio + Vector3.new(0, 0.5, 8)

local function crearCheckpoint(n, cursorAntes, esMeta)
	local arriba = Vector3.new(cursorAntes.X, cursorAntes.Y, cursorAntes.Z + 3 + 6)
	local p = plataforma(arriba, Vector3.new(12, 1, 12),
		esMeta and Color3.fromRGB(255, 200, 0) or Color3.fromRGB(60, 220, 90),
		esMeta and "Meta" or ("Checkpoint" .. n))
	p.Material = Enum.Material.Neon
	etiqueta(p, esMeta and "🏁 META" or ("Etapa " .. n), Color3.new(1, 1, 1))
	checkpoints[n] = p

	p.Touched:Connect(function(hit)
		local jugador = jugadorDe(hit)
		local stats = jugador and jugador:FindFirstChild("leaderstats")
		if not stats or n <= stats.Etapa.Value then return end
		stats.Etapa.Value = n
		if esMeta then
			stats.Monedas.Value += CONFIG.MONEDAS_POR_META
			notificar:FireClient(jugador, "🏆 ¡Completaste el obby! +" .. CONFIG.MONEDAS_POR_META .. " monedas", true)
			for _, otro in ipairs(Players:GetPlayers()) do
				if otro ~= jugador then
					notificar:FireClient(otro, "🎉 " .. jugador.DisplayName .. " completó el obby")
				end
			end
		else
			notificar:FireClient(jugador, "✅ Checkpoint " .. n .. " de " .. (CONFIG.ETAPAS - 1))
		end
	end)
	return Vector3.new(arriba.X, arriba.Y, arriba.Z + 6)
end

for etapa = 1, CONFIG.ETAPAS do
	local dif = (etapa - 1) / math.max(1, CONFIG.ETAPAS - 1)
	local color = COLORES[(etapa - 1) % #COLORES + 1]
	local nombre = ORDEN[(etapa - 1) % #ORDEN + 1]
	cursor = Secciones[nombre](cursor, dif, color, etapa)
	cursor = crearCheckpoint(etapa, cursor, etapa == CONFIG.ETAPAS)
end

-- Animaciones (barras y monedas)
local tiempo = 0
RunService.Heartbeat:Connect(function(dt)
	tiempo += dt
	for _, g in ipairs(giratorios) do
		g.parte.CFrame = CFrame.new(g.centro) * CFrame.Angles(0, tiempo * g.velocidad, 0)
	end
	local flotar = Vector3.new(0, math.sin(tiempo * 3) * 0.3, 0)
	for _, m in ipairs(monedas) do
		m.parte.CFrame = CFrame.new(m.base + flotar) * CFrame.Angles(0, tiempo * 2, 0)
	end
end)

-- Refuerzo: las barras giratorias matan aunque el evento Touched no se dispare
local filtro = OverlapParams.new()
filtro.FilterType = Enum.RaycastFilterType.Exclude
filtro.FilterDescendantsInstances = { mapa }
task.spawn(function()
	while true do
		task.wait(0.1)
		for _, g in ipairs(giratorios) do
			for _, tocada in ipairs(workspace:GetPartsInPart(g.parte, filtro)) do
				local hum = humanoideDe(tocada)
				if hum then hum.Health = 0 end
			end
		end
	end
end)

----------------------------------------------------------------------
-- JUGADORES: puntos, aparición en checkpoint y guardado
----------------------------------------------------------------------
local almacen = nil
if CONFIG.GUARDAR_PROGRESO then
	local ok, res = pcall(function()
		return DataStoreService:GetDataStore("ObbyAventura_v1")
	end)
	if ok then
		almacen = res
	else
		warn("Guardado desactivado (activa 'Enable Studio Access to API Services'): ", res)
	end
end

local cargados = {} -- solo guardamos si cargamos bien, para no borrar progreso

local function guardar(jugador)
	if not almacen or not cargados[jugador] then return end
	local stats = jugador:FindFirstChild("leaderstats")
	if not stats then return end
	local inventario = {}
	local inv = jugador:FindFirstChild("Inventario")
	if inv then
		for _, v in ipairs(inv:GetChildren()) do
			inventario[v.Name] = v.Value
		end
	end
	local datos = { Etapa = stats.Etapa.Value, Monedas = stats.Monedas.Value, Inventario = inventario }
	local ok, err = pcall(function()
		almacen:SetAsync("Jugador_" .. jugador.UserId, datos)
	end)
	if not ok then warn("No se pudo guardar a " .. jugador.Name .. ": " .. tostring(err)) end
end

-- Inventario: un BoolValue por artículo comprado (Value = está equipado)
local function equipado(jugador, id)
	local inv = jugador:FindFirstChild("Inventario")
	local v = inv and inv:FindFirstChild(id)
	return v ~= nil and v.Value
end

local function aplicarEfectos(jugador)
	local personaje = jugador.Character
	local hum = personaje and personaje:FindFirstChildOfClass("Humanoid")
	local raiz = personaje and personaje:FindFirstChild("HumanoidRootPart")
	if not hum or not raiz then return end

	hum.WalkSpeed = equipado(jugador, "Velocidad") and 24 or 16
	hum.UseJumpPower = false
	hum.JumpHeight = equipado(jugador, "SuperSalto") and 11 or 7.2

	-- Rastro arcoíris
	local rastro = raiz:FindFirstChild("TiendaRastro")
	if equipado(jugador, "Rastro") and not rastro then
		local a0 = Instance.new("Attachment")
		a0.Name = "TiendaA0"
		a0.Position = Vector3.new(0, 1, 0)
		a0.Parent = raiz
		local a1 = Instance.new("Attachment")
		a1.Name = "TiendaA1"
		a1.Position = Vector3.new(0, -1, 0)
		a1.Parent = raiz
		local t = Instance.new("Trail")
		t.Name = "TiendaRastro"
		t.Attachment0 = a0
		t.Attachment1 = a1
		t.Lifetime = 0.6
		t.LightEmission = 0.6
		t.Transparency = NumberSequence.new(0.1, 1)
		t.Color = ColorSequence.new({
			ColorSequenceKeypoint.new(0, Color3.fromRGB(255, 60, 60)),
			ColorSequenceKeypoint.new(0.25, Color3.fromRGB(255, 200, 0)),
			ColorSequenceKeypoint.new(0.5, Color3.fromRGB(60, 220, 90)),
			ColorSequenceKeypoint.new(0.75, Color3.fromRGB(0, 170, 255)),
			ColorSequenceKeypoint.new(1, Color3.fromRGB(170, 85, 255)),
		})
		t.Parent = raiz
	elseif not equipado(jugador, "Rastro") and rastro then
		rastro:Destroy()
		for _, nombre in ipairs({ "TiendaA0", "TiendaA1" }) do
			local a = raiz:FindFirstChild(nombre)
			if a then a:Destroy() end
		end
	end

	-- Aura brillante
	local luz = raiz:FindFirstChild("TiendaLuz")
	if equipado(jugador, "Luz") and not luz then
		luz = Instance.new("PointLight")
		luz.Name = "TiendaLuz"
		luz.Color = Color3.fromRGB(120, 220, 255)
		luz.Brightness = 3
		luz.Range = 12
		luz.Parent = raiz
	elseif not equipado(jugador, "Luz") and luz then
		luz:Destroy()
	end
end

local function aparecerEnCheckpoint(jugador, personaje)
	local stats = jugador:FindFirstChild("leaderstats")
	if not stats then return end
	local cp = checkpoints[stats.Etapa.Value]
	if not cp then return end
	personaje:WaitForChild("HumanoidRootPart")
	task.wait() -- deja que Roblox lo coloque primero
	local pos = cp.Position + Vector3.new(0, 4, 0)
	personaje:PivotTo(CFrame.lookAt(pos, pos + Vector3.zAxis))
end

local function alEntrar(jugador)
	local stats = Instance.new("Folder")
	stats.Name = "leaderstats"
	local etapa = Instance.new("IntValue")
	etapa.Name = "Etapa"
	etapa.Parent = stats
	local monedasValor = Instance.new("IntValue")
	monedasValor.Name = "Monedas"
	monedasValor.Parent = stats
	stats.Parent = jugador
	local inventario = Instance.new("Folder")
	inventario.Name = "Inventario"
	inventario.Parent = jugador

	jugador.CharacterAdded:Connect(function(personaje)
		personaje:WaitForChild("Humanoid")
		aparecerEnCheckpoint(jugador, personaje)
		aplicarEfectos(jugador)
	end)

	if almacen then
		local ok, datos = pcall(function()
			return almacen:GetAsync("Jugador_" .. jugador.UserId)
		end)
		if ok then
			cargados[jugador] = true
			if type(datos) == "table" then
				etapa.Value = math.clamp(tonumber(datos.Etapa) or 0, 0, CONFIG.ETAPAS)
				monedasValor.Value = tonumber(datos.Monedas) or 0
				if type(datos.Inventario) == "table" then
					for id, estaPuesto in pairs(datos.Inventario) do
						if ARTICULO_POR_ID[id] then
							local v = Instance.new("BoolValue")
							v.Name = id
							v.Value = estaPuesto == true
							v.Parent = inventario
						end
					end
				end
			end
		else
			warn("No se pudo cargar a " .. jugador.Name .. ": " .. tostring(datos))
		end
	end

	if jugador.Character then
		aparecerEnCheckpoint(jugador, jugador.Character)
		aplicarEfectos(jugador)
	end
end

Players.PlayerAdded:Connect(alEntrar)
for _, j in ipairs(Players:GetPlayers()) do
	task.spawn(alEntrar, j)
end

Players.PlayerRemoving:Connect(function(jugador)
	guardar(jugador)
	cargados[jugador] = nil
end)

game:BindToClose(function()
	for _, j in ipairs(Players:GetPlayers()) do
		guardar(j)
	end
end)

-- Botón "Volver al inicio"
local ultimoReinicio = {}
reiniciar.OnServerEvent:Connect(function(jugador)
	local ahora = os.clock()
	if ultimoReinicio[jugador] and ahora - ultimoReinicio[jugador] < 3 then return end
	ultimoReinicio[jugador] = ahora
	local stats = jugador:FindFirstChild("leaderstats")
	if stats then stats.Etapa.Value = 0 end
	jugador:LoadCharacter()
end)

-- Tienda: comprar y equipar (el servidor comprueba todo, nunca se fía del cliente)
comprar.OnServerEvent:Connect(function(jugador, id)
	local articulo = type(id) == "string" and ARTICULO_POR_ID[id]
	local stats = jugador:FindFirstChild("leaderstats")
	local inv = jugador:FindFirstChild("Inventario")
	if not articulo or not stats or not inv or inv:FindFirstChild(id) then return end
	local faltan = articulo.Precio - stats.Monedas.Value
	if faltan > 0 then
		notificar:FireClient(jugador, "🪙 Te faltan " .. faltan .. " monedas")
		return
	end
	stats.Monedas.Value -= articulo.Precio
	local v = Instance.new("BoolValue")
	v.Name = id
	v.Value = true
	v.Parent = inv
	aplicarEfectos(jugador)
	notificar:FireClient(jugador, "🛍️ ¡Compraste " .. articulo.Nombre .. "!", true)
	task.spawn(guardar, jugador)
end)

equipar.OnServerEvent:Connect(function(jugador, id)
	local inv = jugador:FindFirstChild("Inventario")
	local v = type(id) == "string" and inv and inv:FindFirstChild(id)
	if not v then return end
	v.Value = not v.Value
	aplicarEfectos(jugador)
end)

print("✅ Obby Aventura construido con " .. CONFIG.ETAPAS .. " etapas")
