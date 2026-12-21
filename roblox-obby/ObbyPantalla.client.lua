--[[
	OBBY AVENTURA - Pantalla del jugador
	Pégalo como "LocalScript" dentro de StarterPlayer > StarterPlayerScripts.
	Muestra avisos (checkpoints, meta) y un botón para volver al inicio.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local jugador = Players.LocalPlayer
local remotos = ReplicatedStorage:WaitForChild("ObbyRemotos")
local notificar = remotos:WaitForChild("Notificar")
local reiniciar = remotos:WaitForChild("Reiniciar")
local comprar = remotos:WaitForChild("Comprar")
local equipar = remotos:WaitForChild("Equipar")
local abrirTienda = remotos:WaitForChild("AbrirTienda")
local catalogo = remotos:WaitForChild("Catalogo")
local monedas = jugador:WaitForChild("leaderstats"):WaitForChild("Monedas")
local inventario = jugador:WaitForChild("Inventario")

local gui = Instance.new("ScreenGui")
gui.Name = "ObbyUI"
gui.ResetOnSpawn = false
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
gui.Parent = jugador:WaitForChild("PlayerGui")

local function redondear(obj, radio)
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, radio)
	c.Parent = obj
end

-- Aviso que baja desde arriba
local OCULTO = UDim2.new(0.5, 0, 0, -250) -- bien escondido (arriba está la barra de Roblox)
local VISIBLE = UDim2.new(0.5, 0, 0, 20)

local aviso = Instance.new("TextLabel")
aviso.AnchorPoint = Vector2.new(0.5, 0)
aviso.Position = OCULTO
aviso.Size = UDim2.fromOffset(440, 76)
aviso.BackgroundColor3 = Color3.fromRGB(25, 25, 40)
aviso.BackgroundTransparency = 0.15
aviso.TextColor3 = Color3.new(1, 1, 1)
aviso.Font = Enum.Font.FredokaOne
aviso.TextScaled = true
aviso.Text = ""
aviso.Parent = gui
redondear(aviso, 14)
local relleno = Instance.new("UIPadding")
relleno.PaddingLeft = UDim.new(0, 12)
relleno.PaddingRight = UDim.new(0, 12)
relleno.PaddingTop = UDim.new(0, 8)
relleno.PaddingBottom = UDim.new(0, 8)
relleno.Parent = aviso

local turno = 0
notificar.OnClientEvent:Connect(function(texto, especial)
	turno += 1
	local mio = turno
	aviso.Text = texto
	aviso.BackgroundColor3 = especial and Color3.fromRGB(230, 160, 0) or Color3.fromRGB(25, 25, 40)
	TweenService:Create(aviso, TweenInfo.new(0.35, Enum.EasingStyle.Back), { Position = VISIBLE }):Play()
	task.wait(especial and 4 or 2.2)
	if mio == turno then
		TweenService:Create(aviso, TweenInfo.new(0.3), { Position = OCULTO }):Play()
	end
end)

-- Botón para volver al inicio (pide confirmación)
local boton = Instance.new("TextButton")
boton.AnchorPoint = Vector2.new(0, 1)
boton.Position = UDim2.new(0, 16, 1, -16)
boton.Size = UDim2.fromOffset(190, 46)
boton.BackgroundColor3 = Color3.fromRGB(200, 60, 60)
boton.TextColor3 = Color3.new(1, 1, 1)
boton.Font = Enum.Font.FredokaOne
boton.TextScaled = true
boton.Text = "↺ Volver al inicio"
boton.Parent = gui
redondear(boton, 12)

local confirmando = false
boton.Activated:Connect(function()
	if not confirmando then
		confirmando = true
		boton.Text = "¿Seguro? Toca otra vez"
		task.delay(3, function()
			confirmando = false
			boton.Text = "↺ Volver al inicio"
		end)
		return
	end
	confirmando = false
	boton.Text = "↺ Volver al inicio"
	reiniciar:FireServer()
end)

----------------------------------------------------------------------
-- TIENDA
----------------------------------------------------------------------
local FUENTE = Enum.Font.FredokaOne

local function texto(props)
	local t = Instance.new(props.Clase or "TextLabel")
	t.BackgroundTransparency = 1
	t.TextColor3 = Color3.new(1, 1, 1)
	t.Font = FUENTE
	t.TextScaled = true
	for k, v in pairs(props) do
		if k ~= "Clase" then t[k] = v end
	end
	return t
end

-- Botón para abrir la tienda (encima de "Volver al inicio")
local botonTienda = texto({
	Clase = "TextButton",
	AnchorPoint = Vector2.new(0, 1),
	Position = UDim2.new(0, 16, 1, -72),
	Size = UDim2.fromOffset(190, 46),
	BackgroundTransparency = 0,
	BackgroundColor3 = Color3.fromRGB(255, 170, 0),
	Text = "🛒 Tienda",
	Parent = gui,
})
redondear(botonTienda, 12)

-- Ventana
local ventana = Instance.new("Frame")
ventana.AnchorPoint = Vector2.new(0.5, 0.5)
ventana.Position = UDim2.fromScale(0.5, 0.5)
ventana.Size = UDim2.fromScale(0.9, 0.8)
ventana.BackgroundColor3 = Color3.fromRGB(30, 30, 50)
ventana.Visible = false
ventana.ZIndex = 10 -- la tienda siempre por encima del reloj y los botones
ventana.Parent = gui
redondear(ventana, 18)
local limite = Instance.new("UISizeConstraint")
limite.MaxSize = Vector2.new(520, 520)
limite.Parent = ventana

texto({
	Position = UDim2.fromOffset(16, 12),
	Size = UDim2.new(0.5, -16, 0, 40),
	TextXAlignment = Enum.TextXAlignment.Left,
	Text = "🛒 Tienda",
	Parent = ventana,
})
local saldo = texto({
	AnchorPoint = Vector2.new(1, 0),
	Position = UDim2.new(1, -64, 0, 16),
	Size = UDim2.fromOffset(150, 32),
	TextXAlignment = Enum.TextXAlignment.Right,
	TextColor3 = Color3.fromRGB(255, 215, 0),
	Parent = ventana,
})
local cerrar = texto({
	Clase = "TextButton",
	AnchorPoint = Vector2.new(1, 0),
	Position = UDim2.new(1, -12, 0, 12),
	Size = UDim2.fromOffset(40, 40),
	BackgroundTransparency = 0,
	BackgroundColor3 = Color3.fromRGB(200, 60, 60),
	Text = "X",
	Parent = ventana,
})
redondear(cerrar, 10)

local lista = Instance.new("ScrollingFrame")
lista.Position = UDim2.fromOffset(12, 66)
lista.Size = UDim2.new(1, -24, 1, -78)
lista.BackgroundTransparency = 1
lista.BorderSizePixel = 0
lista.ScrollBarThickness = 6
lista.CanvasSize = UDim2.new()
lista.AutomaticCanvasSize = Enum.AutomaticSize.Y
lista.Parent = ventana
local orden = Instance.new("UIListLayout")
orden.Padding = UDim.new(0, 8)
orden.SortOrder = Enum.SortOrder.LayoutOrder
orden.Parent = lista

local tarjetas = {} -- id -> { boton, precio }

for _, art in ipairs(catalogo:GetChildren()) do
	local tarjeta = Instance.new("Frame")
	tarjeta.Size = UDim2.new(1, -8, 0, 78)
	tarjeta.LayoutOrder = art:GetAttribute("Orden") or 0
	tarjeta.BackgroundColor3 = Color3.fromRGB(50, 50, 75)
	tarjeta.Parent = lista
	redondear(tarjeta, 12)

	texto({
		Position = UDim2.fromOffset(8, 9),
		Size = UDim2.fromOffset(60, 60),
		Text = art:GetAttribute("Icono") or "⭐",
		Parent = tarjeta,
	})
	texto({
		Position = UDim2.fromOffset(76, 8),
		Size = UDim2.new(1, -220, 0, 30),
		TextXAlignment = Enum.TextXAlignment.Left,
		Text = art:GetAttribute("Nombre") or art.Name,
		Parent = tarjeta,
	})
	texto({
		Position = UDim2.fromOffset(76, 40),
		Size = UDim2.new(1, -220, 0, 28),
		TextXAlignment = Enum.TextXAlignment.Left,
		TextColor3 = Color3.fromRGB(200, 200, 220),
		Font = Enum.Font.Gotham,
		Text = art:GetAttribute("Descripcion") or "",
		Parent = tarjeta,
	})
	local botonCompra = texto({
		Clase = "TextButton",
		AnchorPoint = Vector2.new(1, 0.5),
		Position = UDim2.new(1, -10, 0.5, 0),
		Size = UDim2.fromOffset(126, 48),
		BackgroundTransparency = 0,
		Parent = tarjeta,
	})
	redondear(botonCompra, 10)

	local id = art.Name
	botonCompra.Activated:Connect(function()
		if inventario:FindFirstChild(id) then
			equipar:FireServer(id)
		else
			comprar:FireServer(id)
		end
	end)
	tarjetas[id] = { botonCompra = botonCompra, precio = art:GetAttribute("Precio") or 0 }
end

local function refrescar()
	saldo.Text = "🪙 " .. monedas.Value
	for id, t in pairs(tarjetas) do
		local tengo = inventario:FindFirstChild(id)
		if not tengo then
			t.botonCompra.Text = "🪙 " .. t.precio
			t.botonCompra.BackgroundColor3 = monedas.Value >= t.precio
				and Color3.fromRGB(40, 180, 80) or Color3.fromRGB(110, 110, 120)
		elseif tengo.Value then
			t.botonCompra.Text = "Quitar"
			t.botonCompra.BackgroundColor3 = Color3.fromRGB(230, 120, 30)
		else
			t.botonCompra.Text = "Equipar"
			t.botonCompra.BackgroundColor3 = Color3.fromRGB(0, 140, 255)
		end
	end
end

local function vigilar(valor)
	valor.Changed:Connect(refrescar)
end
for _, v in ipairs(inventario:GetChildren()) do vigilar(v) end
inventario.ChildAdded:Connect(function(v)
	vigilar(v)
	refrescar()
end)
monedas.Changed:Connect(refrescar)
refrescar()

local function mostrarTienda(visible)
	ventana.Visible = visible
	if visible then refrescar() end
end
botonTienda.Activated:Connect(function() mostrarTienda(not ventana.Visible) end)
cerrar.Activated:Connect(function() mostrarTienda(false) end)
abrirTienda.OnClientEvent:Connect(function() mostrarTienda(true) end)

----------------------------------------------------------------------
-- CRONÓMETRO (abajo en el centro)
----------------------------------------------------------------------
local RunService = game:GetService("RunService")

local function formatearTiempo(t)
	local minutos = math.floor(t / 60)
	return string.format("%d:%05.2f", minutos, t - minutos * 60)
end

local panelReloj = Instance.new("Frame")
panelReloj.AnchorPoint = Vector2.new(0.5, 1)
panelReloj.Position = UDim2.new(0.5, 0, 1, -16)
panelReloj.Size = UDim2.fromOffset(280, 70)
panelReloj.BackgroundColor3 = Color3.fromRGB(25, 25, 40)
panelReloj.BackgroundTransparency = 0.2
panelReloj.Parent = gui
redondear(panelReloj, 14)

local reloj = texto({
	Position = UDim2.fromOffset(10, 4),
	Size = UDim2.new(1, -20, 0, 40),
	Text = "",
	Parent = panelReloj,
})
local recordTexto = texto({
	Position = UDim2.fromOffset(10, 44),
	Size = UDim2.new(1, -20, 0, 22),
	TextColor3 = Color3.fromRGB(255, 215, 0),
	Text = "",
	Parent = panelReloj,
})

RunService.RenderStepped:Connect(function()
	local inicioCarrera = jugador:GetAttribute("InicioCarrera")
	local final = jugador:GetAttribute("TiempoFinal")
	if inicioCarrera then
		reloj.Text = "⏱️ " .. formatearTiempo(workspace:GetServerTimeNow() - inicioCarrera)
		reloj.TextColor3 = Color3.new(1, 1, 1)
	elseif final then
		reloj.Text = "🏁 " .. formatearTiempo(final)
		reloj.TextColor3 = Color3.fromRGB(255, 215, 0)
	elseif jugador:GetAttribute("EnInicio") then
		reloj.Text = "⏱️ ¡Cruza la SALIDA!"
		reloj.TextColor3 = Color3.fromRGB(150, 255, 170)
	else
		reloj.Text = "Vuelve al inicio para competir"
		reloj.TextColor3 = Color3.fromRGB(200, 200, 220)
	end
	local mejor = jugador:GetAttribute("MejorTiempo_" .. (jugador:GetAttribute("MundoActual") or 1))
	recordTexto.Text = mejor and ("🥇 Tu récord: " .. formatearTiempo(mejor)) or "🥇 Sin récord todavía"
end)

----------------------------------------------------------------------
-- MÚSICA Y SONIDOS
-- Se usan sonidos que vienen dentro de Roblox (rbxasset://), así que
-- funcionan sin subir nada. La música se toca nota a nota cambiando el
-- tono de un sonido corto, como un pequeño sintetizador.
----------------------------------------------------------------------
local SONIDO = {
	-- Si quieres música de verdad, busca una canción en la Creator Store
	-- (Toolbox > Audio), copia su ID y ponlo aquí, por ejemplo:
	-- MUSICA_ID = "rbxassetid://1234567890",
	MUSICA_ID = "",
	VOLUMEN_MUSICA = 0.25,
	VOLUMEN_EFECTOS = 0.6,
	TEMPO = 150, -- pulsos por minuto de la melodía
}

local SoundService = game:GetService("SoundService")
local Debris = game:GetService("Debris")
local sonidoRemoto = remotos:WaitForChild("Sonido")

local PING = "rbxasset://sounds/electronicpingshort.mp3"
local VICTORIA = "rbxasset://sounds/victory.mp3"
local CLIC = "rbxasset://sounds/button.mp3"

-- Toca un sonido una vez. "semitonos" sube o baja el tono (12 = una octava).
local function sonar(id, volumen, semitonos)
	local s = Instance.new("Sound")
	s.SoundId = id
	s.Volume = volumen or SONIDO.VOLUMEN_EFECTOS
	s.PlaybackSpeed = 2 ^ ((semitonos or 0) / 12)
	s.Parent = SoundService
	s:Play()
	Debris:AddItem(s, 6)
end

local function arpegio(notas, pausa)
	task.spawn(function()
		for _, n in ipairs(notas) do
			sonar(PING, SONIDO.VOLUMEN_EFECTOS, n)
			task.wait(pausa)
		end
	end)
end

local EFECTOS = {
	Moneda = function() sonar(PING, 0.7, 8) end,
	Checkpoint = function() arpegio({ 0, 4, 7, 12 }, 0.07) end,
	Meta = function() sonar(VICTORIA, 0.9) end,
	Mundo = function() arpegio({ 0, 7, 12, 7, 12, 19, 24 }, 0.09) end,
	Record = function()
		task.delay(1.2, function() arpegio({ 0, 4, 7, 12, 16, 19, 24 }, 0.06) end)
	end,
	Salida = function()
		sonar(PING, 0.7, 0)
		task.delay(0.15, function() sonar(PING, 0.7, 7) end)
	end,
	Compra = function() arpegio({ 7, 12, 19 }, 0.06) end,
	Error = function() sonar(CLIC, 0.7, -8) end,
}

sonidoRemoto.OnClientEvent:Connect(function(nombre)
	local efecto = EFECTOS[nombre]
	if efecto then efecto() end
end)

-- Clic al pulsar los botones de la pantalla
for _, b in ipairs({ boton, botonTienda, cerrar }) do
	b.Activated:Connect(function() sonar(CLIC, 0.4) end)
end

-- Música de fondo
local musicaActiva = true
local carpetaMundos = remotos:WaitForChild("Mundos")
local function tonoMundo()
	local c = carpetaMundos:FindFirstChild(tostring(jugador:GetAttribute("MundoActual") or 1))
	return c and c:GetAttribute("Tono") or 0
end

-- Melodía alegre de 4 compases (acordes Do - Sol - La menor - Fa).
-- Cada número es una nota en semitonos; false = silencio.
local MELODIA = {
	0, false, 4, false, 7, 4, 0, false,
	2, false, -1, false, -5, -1, 2, false,
	0, false, -3, false, 4, 0, -3, false,
	-3, 0, 5, 4, 2, 0, 2, false,
}
local BAJO = { -12, -17, -15, -19 } -- una nota grave por compás

local cancion = nil
if SONIDO.MUSICA_ID ~= "" then
	cancion = Instance.new("Sound")
	cancion.SoundId = SONIDO.MUSICA_ID
	cancion.Looped = true
	cancion.Volume = SONIDO.VOLUMEN_MUSICA
	cancion.Parent = SoundService
	cancion:Play()
else
	task.spawn(function()
		local paso = 60 / SONIDO.TEMPO / 2 -- corcheas
		local inicioMusica = os.clock()
		local i = 0
		while true do
			if musicaActiva then
				local idx = i % #MELODIA
				local nota = MELODIA[idx + 1]
				local tono = tonoMundo()
				if nota then sonar(PING, SONIDO.VOLUMEN_MUSICA, nota + tono) end
				if idx % 4 == 0 then
					local compas = math.floor(idx / 8) + 1
					sonar(PING, SONIDO.VOLUMEN_MUSICA * 1.6, BAJO[compas] + tono)
				end
			end
			i += 1
			-- espera calculada desde el inicio para que el ritmo no se desfase
			task.wait(math.max(0, inicioMusica + i * paso - os.clock()))
		end
	end)
end

local botonMusica = texto({
	Clase = "TextButton",
	AnchorPoint = Vector2.new(0, 1),
	Position = UDim2.new(0, 16, 1, -128),
	Size = UDim2.fromOffset(190, 46),
	BackgroundTransparency = 0,
	BackgroundColor3 = Color3.fromRGB(90, 70, 200),
	Text = "🔊 Música",
	Parent = gui,
})
redondear(botonMusica, 12)
botonMusica.Activated:Connect(function()
	musicaActiva = not musicaActiva
	botonMusica.Text = musicaActiva and "🔊 Música" or "🔇 Música"
	if cancion then cancion.Playing = musicaActiva end
	sonar(CLIC, 0.4)
end)

----------------------------------------------------------------------
-- OBSTÁCULOS QUE SE RESUELVEN EN LA PANTALLA DEL JUGADOR
-- (el personaje lo controla su propio jugador, por eso el impulso
-- del trampolín se aplica aquí para que se sienta al instante)
----------------------------------------------------------------------
local CollectionService = game:GetService("CollectionService")

local function alEtiquetar(etiqueta, funcion)
	for _, parte in ipairs(CollectionService:GetTagged(etiqueta)) do
		task.spawn(funcion, parte)
	end
	CollectionService:GetInstanceAddedSignal(etiqueta):Connect(funcion)
end

-- Trampolines
alEtiquetar("Trampolin", function(trampolin)
	local listo = true
	trampolin.Touched:Connect(function(hit)
		local personaje = jugador.Character
		if not listo or not personaje or not hit:IsDescendantOf(personaje) then return end
		local raiz = personaje:FindFirstChild("HumanoidRootPart")
		if not raiz then return end
		listo = false
		local v = raiz.AssemblyLinearVelocity
		raiz.AssemblyLinearVelocity = Vector3.new(v.X, trampolin:GetAttribute("Fuerza") or 90, v.Z)
		sonar(PING, 0.6, -7) -- ¡boing!
		task.delay(0.1, function() sonar(PING, 0.5, 0) end)
		task.delay(0.4, function() listo = true end)
	end)
end)

-- Cintas: franjas blancas que se deslizan en la dirección del empuje
local franjasDe = {} -- cinta -> lista de franjas

alEtiquetar("Cinta", function(cinta)
	local empuje = cinta:GetAttribute("Empuje")
	if franjasDe[cinta] or typeof(empuje) ~= "Vector3" or empuje.Magnitude == 0 then return end
	local dir = empuje.Unit
	local porX = math.abs(dir.X) > 0.5
	local largo = porX and cinta.Size.X or cinta.Size.Z
	local ancho = porX and cinta.Size.Z or cinta.Size.X
	local lista = {}
	for k = 0, 2 do
		local f = Instance.new("Part")
		f.Anchored = true
		f.CanCollide = false
		f.CanTouch = false
		f.CanQuery = false
		f.CastShadow = false
		f.Material = Enum.Material.Neon
		f.Color = Color3.new(1, 1, 1)
		f.Transparency = 0.4
		f.Size = Vector3.new(0.5, 0.1, ancho - 0.4)
		f.Parent = workspace
		table.insert(lista, { franja = f, desfase = k / 3 })
	end
	franjasDe[cinta] = { lista = lista, dir = dir, largo = largo, velocidad = empuje.Magnitude }
	cinta.AncestryChanged:Connect(function()
		if not cinta:IsDescendantOf(workspace) and franjasDe[cinta] then
			for _, e in ipairs(franjasDe[cinta].lista) do e.franja:Destroy() end
			franjasDe[cinta] = nil
		end
	end)
end)

RunService.RenderStepped:Connect(function()
	local ahora = os.clock()
	for cinta, datos in pairs(franjasDe) do
		local arriba = cinta.Position + Vector3.new(0, cinta.Size.Y / 2 + 0.06, 0)
		for _, e in ipairs(datos.lista) do
			local avance = ((ahora * datos.velocidad / datos.largo + e.desfase) % 1 - 0.5) * (datos.largo - 0.6)
			e.franja.CFrame = CFrame.fromMatrix(arriba + datos.dir * avance, datos.dir, Vector3.yAxis)
		end
	end
end)

----------------------------------------------------------------------
-- PASES CON ROBUX (dentro de la ventana de la tienda)
----------------------------------------------------------------------
local MarketplaceService = game:GetService("MarketplaceService")
local carpetaPases = remotos:WaitForChild("Pases")

texto({ -- título de la sección
	Size = UDim2.new(1, -8, 0, 40),
	LayoutOrder = 1000,
	TextXAlignment = Enum.TextXAlignment.Left,
	TextColor3 = Color3.fromRGB(255, 215, 0),
	Text = "⭐ Pases con Robux",
	Parent = lista,
})

local tarjetasPase = {} -- { config, boton, precio }

local function refrescarPases()
	for _, t in ipairs(tarjetasPase) do
		local c = t.config
		local idRoblox = c:GetAttribute("RobloxId") or 0
		local gris = Color3.fromRGB(110, 110, 120)
		if idRoblox == 0 then
			t.boton.Text = "No disponible"
			t.boton.BackgroundColor3 = gris
		elseif c:GetAttribute("Tipo") == "Pase" and jugador:GetAttribute("Pase_" .. c.Name) then
			t.boton.Text = "✓ Es tuyo"
			t.boton.BackgroundColor3 = Color3.fromRGB(40, 180, 80)
		elseif c.Name == "SaltarEtapa" and not jugador:GetAttribute("PuedeSaltar") then
			t.boton.Text = "¡Ya casi llegas!"
			t.boton.BackgroundColor3 = gris
		else
			t.boton.Text = t.precio and ("R$ " .. t.precio) or "Comprar"
			t.boton.BackgroundColor3 = Color3.fromRGB(0, 170, 90)
		end
	end
end

for _, c in ipairs(carpetaPases:GetChildren()) do
	local tarjeta = Instance.new("Frame")
	tarjeta.Size = UDim2.new(1, -8, 0, 78)
	tarjeta.LayoutOrder = 1000 + (c:GetAttribute("Orden") or 0)
	tarjeta.BackgroundColor3 = Color3.fromRGB(70, 55, 20)
	tarjeta.Parent = lista
	redondear(tarjeta, 12)
	texto({ Position = UDim2.fromOffset(8, 9), Size = UDim2.fromOffset(60, 60), Text = c:GetAttribute("Icono") or "⭐", Parent = tarjeta })
	texto({
		Position = UDim2.fromOffset(76, 8), Size = UDim2.new(1, -220, 0, 30),
		TextXAlignment = Enum.TextXAlignment.Left, Text = c:GetAttribute("Nombre") or c.Name, Parent = tarjeta,
	})
	texto({
		Position = UDim2.fromOffset(76, 40), Size = UDim2.new(1, -220, 0, 28),
		TextXAlignment = Enum.TextXAlignment.Left, TextColor3 = Color3.fromRGB(230, 220, 190),
		Font = Enum.Font.Gotham, Text = c:GetAttribute("Descripcion") or "", Parent = tarjeta,
	})
	local botonPase = texto({
		Clase = "TextButton", AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -10, 0.5, 0),
		Size = UDim2.fromOffset(126, 48), BackgroundTransparency = 0, Parent = tarjeta,
	})
	redondear(botonPase, 10)
	local datos = { config = c, boton = botonPase, precio = nil }
	table.insert(tarjetasPase, datos)

	local idRoblox = c:GetAttribute("RobloxId") or 0
	local esPase = c:GetAttribute("Tipo") == "Pase"
	if idRoblox ~= 0 then
		-- Pide a Roblox el precio en Robux para mostrarlo en el botón
		task.spawn(function()
			local ok, info = pcall(function()
				return MarketplaceService:GetProductInfo(idRoblox,
					esPase and Enum.InfoType.GamePass or Enum.InfoType.Product)
			end)
			if ok and info and info.PriceInRobux then
				datos.precio = info.PriceInRobux
				refrescarPases()
			end
		end)
	end

	botonPase.Activated:Connect(function()
		sonar(CLIC, 0.4)
		if idRoblox == 0 then return end
		if esPase then
			if not jugador:GetAttribute("Pase_" .. c.Name) then
				MarketplaceService:PromptGamePassPurchase(jugador, idRoblox)
			end
		elseif not (c.Name == "SaltarEtapa" and not jugador:GetAttribute("PuedeSaltar")) then
			MarketplaceService:PromptProductPurchase(jugador, idRoblox)
		end
	end)
end

jugador.AttributeChanged:Connect(function(nombre)
	if nombre:sub(1, 5) == "Pase_" or nombre == "PuedeSaltar" then refrescarPases() end
end)
refrescarPases()

----------------------------------------------------------------------
-- MUNDOS: ambiente de cada mundo y selector para viajar entre ellos
----------------------------------------------------------------------
local Lighting = game:GetService("Lighting")
local irAMundo = remotos:WaitForChild("IrAMundo")

-- Luz y niebla de cada mundo. Solo cambia en la pantalla de este jugador.
local AMBIENTE_NORMAL = {
	ClockTime = Lighting.ClockTime,
	Brightness = Lighting.Brightness,
	OutdoorAmbient = Lighting.OutdoorAmbient,
	FogEnd = Lighting.FogEnd,
	FogColor = Lighting.FogColor,
}
local AMBIENTES = {
	["2"] = { -- Hielo: tarde fría con niebla
		ClockTime = 16, Brightness = 2.5, OutdoorAmbient = Color3.fromRGB(170, 195, 235),
		FogEnd = 450, FogColor = Color3.fromRGB(205, 228, 255),
	},
	["3"] = { -- Espacio: de noche, con estrellas
		ClockTime = 0, Brightness = 1, OutdoorAmbient = Color3.fromRGB(70, 55, 130),
		FogEnd = 100000, FogColor = Color3.fromRGB(10, 5, 30),
	},
}

local function aplicarAmbiente()
	local m = tostring(jugador:GetAttribute("MundoActual") or 1)
	local destino = AMBIENTES[m] or AMBIENTE_NORMAL
	TweenService:Create(Lighting, TweenInfo.new(1.5), destino):Play()
	-- La gravedad de tu propio personaje la calcula tu pantalla: en el espacio flotas
	local config = carpetaMundos:FindFirstChild(m)
	workspace.Gravity = config and config:GetAttribute("Gravedad") or 196.2
end
jugador:GetAttributeChangedSignal("MundoActual"):Connect(aplicarAmbiente)
aplicarAmbiente()

-- Botón y ventana del selector
local botonMundos = texto({
	Clase = "TextButton",
	AnchorPoint = Vector2.new(0, 1),
	Position = UDim2.new(0, 16, 1, -184),
	Size = UDim2.fromOffset(190, 46),
	BackgroundTransparency = 0,
	BackgroundColor3 = Color3.fromRGB(0, 160, 120),
	Text = "🌍 Mundos",
	Parent = gui,
})
redondear(botonMundos, 12)

local ventanaMundos = Instance.new("Frame")
ventanaMundos.AnchorPoint = Vector2.new(0.5, 0.5)
ventanaMundos.Position = UDim2.fromScale(0.5, 0.5)
ventanaMundos.Size = UDim2.fromScale(0.9, 0.7)
ventanaMundos.BackgroundColor3 = Color3.fromRGB(20, 40, 50)
ventanaMundos.Visible = false
ventanaMundos.ZIndex = 10
ventanaMundos.Parent = gui
redondear(ventanaMundos, 18)
local limiteMundos = Instance.new("UISizeConstraint")
limiteMundos.MaxSize = Vector2.new(520, 400)
limiteMundos.Parent = ventanaMundos

texto({
	Position = UDim2.fromOffset(16, 12), Size = UDim2.new(1, -80, 0, 40),
	TextXAlignment = Enum.TextXAlignment.Left, Text = "🌍 Mundos", Parent = ventanaMundos,
})
local cerrarMundos = texto({
	Clase = "TextButton", AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, -12, 0, 12),
	Size = UDim2.fromOffset(40, 40), BackgroundTransparency = 0,
	BackgroundColor3 = Color3.fromRGB(200, 60, 60), Text = "X", Parent = ventanaMundos,
})
redondear(cerrarMundos, 10)

local listaMundos = Instance.new("ScrollingFrame")
listaMundos.Position = UDim2.fromOffset(12, 66)
listaMundos.Size = UDim2.new(1, -24, 1, -78)
listaMundos.BackgroundTransparency = 1
listaMundos.BorderSizePixel = 0
listaMundos.ScrollBarThickness = 6
listaMundos.CanvasSize = UDim2.new()
listaMundos.AutomaticCanvasSize = Enum.AutomaticSize.Y
listaMundos.Parent = ventanaMundos
local ordenMundos = Instance.new("UIListLayout")
ordenMundos.Padding = UDim.new(0, 8)
ordenMundos.SortOrder = Enum.SortOrder.LayoutOrder
ordenMundos.Parent = listaMundos

local tarjetasMundo = {} -- número de mundo -> botón

for _, c in ipairs(carpetaMundos:GetChildren()) do
	local numero = tonumber(c.Name)
	local tarjeta = Instance.new("Frame")
	tarjeta.Size = UDim2.new(1, -8, 0, 78)
	tarjeta.LayoutOrder = numero
	tarjeta.BackgroundColor3 = Color3.fromRGB(35, 65, 80)
	tarjeta.Parent = listaMundos
	redondear(tarjeta, 12)
	texto({ Position = UDim2.fromOffset(8, 9), Size = UDim2.fromOffset(60, 60), Text = c:GetAttribute("Icono") or "🌍", Parent = tarjeta })
	texto({
		Position = UDim2.fromOffset(76, 8), Size = UDim2.new(1, -220, 0, 30),
		TextXAlignment = Enum.TextXAlignment.Left,
		Text = numero .. ". " .. (c:GetAttribute("Nombre") or "") .. "  (" .. (c:GetAttribute("Etapas") or 0) .. " etapas)",
		Parent = tarjeta,
	})
	texto({
		Position = UDim2.fromOffset(76, 40), Size = UDim2.new(1, -220, 0, 28),
		TextXAlignment = Enum.TextXAlignment.Left, TextColor3 = Color3.fromRGB(190, 220, 230),
		Font = Enum.Font.Gotham, Text = c:GetAttribute("Descripcion") or "", Parent = tarjeta,
	})
	local botonIr = texto({
		Clase = "TextButton", AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -10, 0.5, 0),
		Size = UDim2.fromOffset(126, 48), BackgroundTransparency = 0, Parent = tarjeta,
	})
	redondear(botonIr, 10)
	botonIr.Activated:Connect(function()
		sonar(CLIC, 0.4)
		if numero <= (jugador:GetAttribute("MundoMax") or 1) then
			irAMundo:FireServer(numero)
			ventanaMundos.Visible = false
		else
			sonar(CLIC, 0.7, -8)
		end
	end)
	tarjetasMundo[numero] = botonIr
end

local function refrescarMundos()
	local maximo = jugador:GetAttribute("MundoMax") or 1
	local actual = jugador:GetAttribute("MundoActual") or 1
	for numero, b in pairs(tarjetasMundo) do
		if numero > maximo then
			b.Text = "🔒 Bloqueado"
			b.BackgroundColor3 = Color3.fromRGB(110, 110, 120)
		elseif numero == actual then
			b.Text = "Estás aquí"
			b.BackgroundColor3 = Color3.fromRGB(0, 140, 255)
		else
			b.Text = "Ir ➜"
			b.BackgroundColor3 = Color3.fromRGB(40, 180, 80)
		end
	end
end
jugador.AttributeChanged:Connect(function(nombre)
	if nombre == "MundoMax" or nombre == "MundoActual" then refrescarMundos() end
end)
refrescarMundos()

botonMundos.Activated:Connect(function()
	sonar(CLIC, 0.4)
	ventanaMundos.Visible = not ventanaMundos.Visible
	if ventanaMundos.Visible then
		ventana.Visible = false -- cierra la tienda si estaba abierta
		refrescarMundos()
	end
end)
cerrarMundos.Activated:Connect(function()
	sonar(CLIC, 0.4)
	ventanaMundos.Visible = false
end)
