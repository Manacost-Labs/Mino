package main

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"strconv"

	mino "github.com/Manacost-Labs/Mino/bindings/go"
)

func number(index, fallback int) int {
	if index >= len(os.Args) {
		return fallback
	}
	n, err := strconv.Atoi(os.Args[index])
	if err != nil {
		log.Fatal(err)
	}
	return n
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "--json" {
		var board mino.Board
		if err := json.NewDecoder(os.Stdin).Decode(&board); err != nil {
			log.Fatal(err)
		}
		files, err := mino.RenderBoard("../..", board)
		if err != nil {
			log.Fatal(err)
		}
		if err = json.NewEncoder(os.Stdout).Encode(files); err != nil {
			log.Fatal(err)
		}
		return
	}
	bonus, damage := number(1, 6), number(2, 2)
	maximum := 3 + bonus
	files, err := mino.RenderBoard("../..", mino.Board{
		Mode: "standard", Out: "../../dist/go",
		Cards: []mino.Card{
			{"id": "CORE_ULD_723", "attack": 1 + bonus, "health": 1 + bonus, "shield": true},
			{"id": "RLK_223", "attack": maximum, "health": maximum - damage, "maxHealth": maximum, "gold": true},
			{"id": "CORE_ULD_723", "attack": 1 + bonus, "health": 1, "reborn": false},
		},
	})
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(files.PNG, files.HTML)
}
